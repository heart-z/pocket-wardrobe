(() => {
  const bridge = window.WardrobeAndroid;
  if (!bridge) return;

  const backupName = /^随身衣橱备份-\d{4}-\d{2}-\d{2}\.json$/;
  const chunkBytes = 48 * 1024;
  const maxBytes = 128 * 1024 * 1024;
  let transferring = false;

  function showStatus(message) {
    const status = document.querySelector('dialog[open] .backup-status');
    if (status) {
      status.textContent = message;
      status.hidden = false;
    }
  }

  function encode(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 4096) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 4096));
    }
    return btoa(binary);
  }

  document.addEventListener('click', async event => {
    const link = event.target;
    if (event.isTrusted || !(link instanceof HTMLAnchorElement) ||
        link.protocol !== 'blob:' || !backupName.test(link.download)) return;
    event.preventDefault();

    if (transferring) return;
    transferring = true;
    let started = false;
    try {
      const response = await fetch(link.href);
      if (!response.ok) throw new Error('无法读取备份。');
      const blob = await response.blob();
      if (!blob.size) throw new Error('备份文件为空。');
      if (blob.size > maxBytes) throw new Error('备份超过 128 MiB，无法导出。');
      if (!bridge.beginBackup(link.download)) {
        showStatus('暂时无法开始导出。');
        return;
      }
      started = true;
      for (let offset = 0; offset < blob.size; offset += chunkBytes) {
        const chunk = new Uint8Array(await blob.slice(offset, offset + chunkBytes).arrayBuffer());
        if (!bridge.appendBackup(encode(chunk))) throw new Error('无法写入备份。');
      }
      if (!bridge.finishBackup()) throw new Error('无法准备备份。');
      started = false;
      showStatus('已交给系统文件选择器。');
    } catch (error) {
      if (started) bridge.abortBackup();
      showStatus(error.message || '无法导出备份，请重试。');
    } finally {
      transferring = false;
    }
  }, true);
})();
