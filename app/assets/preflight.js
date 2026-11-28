(function () {
  var chromium = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent);
  var needsUpdate = chromium && Number(chromium[1]) < 93;
  window.wardrobeReady = Boolean(!needsUpdate && window.indexedDB &&
    window.crypto && typeof window.crypto.randomUUID === 'function' &&
    window.HTMLDialogElement && typeof window.HTMLDialogElement.prototype.showModal === 'function');
  if (!window.wardrobeReady) {
    var message = document.createElement('p');
    message.className = 'compatibility';
    message.textContent = '当前环境无法打开衣橱。请更新 Android System WebView 或 Chrome 后重试。';
    document.querySelector('#main').appendChild(message);
  }
})();
