// Runs in WebKit's isolated client world. Keep the shared peer unchanged.
// No privileged message bridge, no inspection of messages or form values.
(() => {
  const style = document.createElement('style');
  style.textContent = '[data-act=install-help]{display:none!important}';
  document.head.append(style);
  // A software keyboard can leave the name visible while covering the
  // submit button. Move only the form the user is currently editing.
  function revealForm() {
    requestAnimationFrame(() => {
      if (document.activeElement?.id !== 'nickname') return;
      const form = document.getElementById('register');
      if (!form) return;
      const box = form.getBoundingClientRect();
      if (box.bottom > innerHeight && box.height <= innerHeight)
        form.scrollIntoView({block: 'center', behavior: 'instant'});
    });
  }
  window.addEventListener('resize', revealForm);
  document.addEventListener('focusin', event => {
    if (event.target.id === 'nickname') revealForm();
  });
  function refresh() {
    for (const a of document.querySelectorAll('.welcome a.source-link, #sheet-body footer a.source-link')) {
      a.href = 'https://github.com/kafka-esq/the-forum/tree/source/iphone-0.1.0';
    }
    const note = document.querySelector('.welcome #local-profile');
    if (note && !note.dataset.iphone) {
      const field = document.getElementById('nickname');
      field.setAttribute('autocorrect', 'off');
      field.setAttribute('spellcheck', 'false');
      field.setAttribute('enterkeyhint', 'go');
      note.dataset.iphone = 'true';
      note.textContent = 'Your profile and chats stay on this iPhone. Back up your profile before deleting the app.';
    }
    // A download request can be cancelled in Files. Only checking the
    // resulting backup can tell us that the file actually opens.
    const travel = document.querySelector('#sheet-body #travel');
    if (travel && !travel.dataset.iphone) {
      travel.dataset.iphone = 'true';
      const save = travel.querySelector('#travel-download');
      if (save) save.textContent = 'Save encrypted file';
      const retry = travel.querySelector('button[type=submit]');
      if (travel.querySelector('#travel-check') && retry?.textContent === 'Download again') {
        retry.textContent = 'Save again';
        travel.querySelector('p').textContent = 'Choose a folder in Files for The-Forum-Profile.forum. If you cancelled, tap Save again.';
        travel.querySelector('p.sub').textContent = 'Before moving, check that the file opens with your recovery key. Keep the original profile until you’ve checked the new one.';
      }
    }
    const toast = document.getElementById('toast');
    if (toast?.textContent === 'Look for the signed post in your downloads.')
      toast.textContent = 'Choose a folder in Files to save the signed post.';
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
  for (const id of ['client', 'sheet-body', 'toast']) {
    observer.observe(document.getElementById(id), {childList:true});
  }
  refresh();
})();
