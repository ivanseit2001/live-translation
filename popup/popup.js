document.addEventListener('DOMContentLoaded', () => {
  const speakBtn = document.getElementById('speak');
  const clearBtn = document.getElementById('clear');
  const textEl = document.getElementById('text');
  const status = document.getElementById('status');

  async function sendOverlayMessage(action, text = '') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab is available.');

    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ['content/overlay.css']
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/overlay.js']
    });
    await chrome.tabs.sendMessage(tab.id, {
      type: 'LIVE_TRANSLATION_OVERLAY',
      action,
      text
    });
  }

  speakBtn.addEventListener('click', async () => {
    const txt = textEl.value.trim();
    if (!txt) {
      status.textContent = 'Nothing to show.';
      return;
    }

    status.textContent = 'Showing on page...';
    try {
      await sendOverlayMessage('show', txt);
      status.textContent = 'Subtitle shown on the active page.';
    } catch (error) {
      status.textContent = `Could not show subtitle: ${error.message}`;
    }
  });

  clearBtn.addEventListener('click', async () => {
    textEl.value = '';
    status.textContent = 'Clearing...';
    try {
      await sendOverlayMessage('clear');
      status.textContent = 'Subtitle cleared.';
    } catch (error) {
      status.textContent = `Could not clear subtitle: ${error.message}`;
    }
  });
});
