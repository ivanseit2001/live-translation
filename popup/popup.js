document.addEventListener('DOMContentLoaded', () => {
  const speakBtn = document.getElementById('speak');
  const clearBtn = document.getElementById('clear');
  const textEl = document.getElementById('text');
  const status = document.getElementById('status');

  speakBtn.addEventListener('click', () => {
    const txt = textEl.value.trim();
    if (!txt) {
      status.textContent = 'Nothing to show.';
      return;
    }
    // For this simple test, just display the text in the status and log it.
    status.textContent = 'Shown in console';
    console.log('Popup text:', txt);
  });

  clearBtn.addEventListener('click', () => {
    textEl.value = '';
    status.textContent = 'Cleared';
  });
});
