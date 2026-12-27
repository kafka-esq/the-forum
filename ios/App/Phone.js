// Runs in WebKit's isolated client world. Keep the shared peer unchanged.
// No privileged message bridge, no inspection of messages or form values.
(() => {
  const style = document.createElement('style');
  style.textContent = '[data-act=install-help]{display:none!important}';
  document.head.append(style);
  function refresh() {
    const note = document.querySelector('.welcome #local-profile');
    if (note && !note.dataset.iphone) {
      note.dataset.iphone = 'true';
      note.textContent = 'Your profile and chats stay on this iPhone. Back up your profile before deleting the app.';
    }
    const settings = document.querySelector('#sheet-body #remember-drafts');
    if (settings && !settings.dataset.iphone) {
      settings.dataset.iphone = 'true';
      const body = document.getElementById('sheet-body');
      for (const label of body.querySelectorAll('p.sub')) {
        if (label.textContent === 'This browser') label.textContent = 'This iPhone';
        if (label.textContent.startsWith('Your profile and messages live in this browser.'))
          label.textContent = 'Anyone with access to this app can use your profile. Back it up before moving or deleting the app.';
        if (label.textContent.startsWith('Save drafts for your conversations on this device.'))
          label.textContent = 'Save drafts on this iPhone. Anyone who opens the app can read them. Turning this off clears saved drafts.';
      }
    }
  }
  const observer = new MutationObserver(refresh);
  for (const id of ['client', 'sheet-body']) {
    observer.observe(document.getElementById(id), {childList:true});
  }
  refresh();
})();
