(() => {
  const main = document.querySelector('#main');
  document.querySelector('#nav').addEventListener('click', event => {
    if (event.target.closest('[data-action="tab"]')) main.scrollTop = 0;
  });
  const key = 'pocket-wardrobe-example-loaded';
  if (!window.wardrobeReady) {
    const message = main.querySelector('.compatibility');
    if (message) message.textContent = '请在新版 Edge、Chrome 或 Safari 中打开衣橱。';
    return;
  }

  let firstVisit = true;
  try { firstVisit = localStorage.getItem(key) !== 'yes'; }
  catch { /* Private browsing may restrict storage. */ }
  if (!firstVisit) return;
  const observer = new MutationObserver(() => {
    if (!document.querySelector('#nav [data-action="tab"]')) return;
    observer.disconnect();
    main.querySelector('[data-action="demo"]')?.click();
    try { localStorage.setItem(key, 'yes'); }
    catch { /* The example is still available from the empty view. */ }
  });
  observer.observe(main, { childList: true, subtree: true });
})();
