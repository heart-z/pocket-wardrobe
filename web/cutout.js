(() => {
  const size = 320;
  const mean = [.485, .456, .406];
  const deviation = [.229, .224, .225];
  let session;

  function embeddedBytes(id) {
    const data = document.getElementById(id);
    if (!data?.textContent) throw new Error('找不到本地抠图模型');
    const binary = atob(data.textContent);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < bytes.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  async function loadSession() {
    const runtime = window.ort;
    if (!runtime || !window.WebAssembly) throw new Error('当前浏览器无法运行本地抠图');
    const model = embeddedBytes('cutout-model');
    const wasmUrl = URL.createObjectURL(new Blob([embeddedBytes('cutout-runtime')], { type: 'application/wasm' }));
    runtime.env.wasm.numThreads = 1;
    runtime.env.wasm.proxy = false;
    runtime.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': wasmUrl, 'ort-wasm.wasm': wasmUrl };
    try {
      return await runtime.InferenceSession.create(model, { executionProviders: ['wasm'] });
    } finally {
      URL.revokeObjectURL(wasmUrl);
    }
  }

  function canvas(width, height) {
    const element = document.createElement('canvas');
    element.width = width;
    element.height = height;
    return element;
  }

  function imageTensor(bitmap) {
    const context = canvas(size, size).getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size, size);
    context.drawImage(bitmap, 0, 0, size, size);
    const rgba = context.getImageData(0, 0, size, size).data;
    let maximum = 1;
    for (let index = 0; index < rgba.length; index += 4) {
      maximum = Math.max(maximum, rgba[index], rgba[index + 1], rgba[index + 2]);
    }
    const plane = size * size;
    const chw = new Float32Array(plane * 3);
    // U²-Net expects all values for each RGB channel together, with ImageNet normalization.
    for (let channel = 0; channel < 3; channel++) {
      for (let index = 0; index < plane; index++) {
        chw[channel * plane + index] = (rgba[index * 4 + channel] / maximum - mean[channel]) / deviation[channel];
      }
    }
    return new window.ort.Tensor('float32', chw, [1, 3, size, size]);
  }

  function maskCanvas(tensor) {
    const width = tensor.dims.at(-1);
    const height = tensor.dims.at(-2);
    const values = tensor.data;
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const value of values) {
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
    const range = maximum - minimum;
    if (!Number.isFinite(range) || range < 1e-6) throw new Error('这张照片识别不出可抠取的主体');
    const mask = canvas(width, height);
    const context = mask.getContext('2d');
    const image = context.createImageData(width, height);
    for (let index = 0; index < values.length; index++) {
      image.data[index * 4 + 3] = (values[index] - minimum) * 255 / range;
    }
    context.putImageData(image, 0, 0);
    return mask;
  }

  async function remove(bitmap) {
    if (!bitmap?.width || !bitmap?.height) throw new Error('照片无法读取');
    session ||= loadSession().catch(error => {
      session = undefined;
      throw error;
    });
    const model = await session;
    const outputName = model.outputNames[0];
    const outputs = await model.run({ [model.inputNames[0]]: imageTensor(bitmap) }, [outputName]);
    const mask = maskCanvas(outputs[outputName]);
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const output = canvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const context = output.getContext('2d');
    context.drawImage(bitmap, 0, 0, output.width, output.height);
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(mask, 0, 0, output.width, output.height);
    context.globalCompositeOperation = 'source-over';
    return output;
  }

  window.wardrobeCutout = { remove };
})();
