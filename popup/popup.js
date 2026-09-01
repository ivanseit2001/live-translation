document.addEventListener('DOMContentLoaded', async () => {
  const toggleBtn = document.getElementById('toggleBtn');
  const optionsLink = document.getElementById('optionsLink');
  const statusBadge = document.getElementById('statusBadge');
  const tabLabel = document.getElementById('tabLabel');
  const errorText = document.getElementById('errorText');

  const showError = (message) => {
    errorText.textContent = message || 'Something went wrong.';
    errorText.classList.remove('hidden');
  };

  const clearError = () => {
    errorText.textContent = '';
    errorText.classList.add('hidden');
  };

  const getSession = async () => {
    const result = await chrome.storage.session.get('session');
    return result.session || { active: false, tabId: null, status: 'idle' };
  };

  const updateUi = async () => {
    const session = await getSession();
    const active = Boolean(session.active);

    statusBadge.textContent = active ? 'Live' : 'Idle';
    statusBadge.classList.toggle('live', active);
    statusBadge.classList.toggle('idle', !active);
    statusBadge.classList.remove('error');

    toggleBtn.textContent = active ? 'Stop on this tab' : 'Start on this tab';

    if (active) {
      tabLabel.textContent = session.tabId != null
        ? `Listening on tab ${session.tabId}.`
        : 'Listening on this tab.';
    } else {
      tabLabel.textContent = 'Open YouTube, Twitch, or any tab with speech, then start.';
    }
  };

  optionsLink.addEventListener('click', (event) => {
    event.preventDefault();
    clearError();

    const optionsUrl = chrome.runtime.getURL('options/options.html');
    chrome.tabs.create({ url: optionsUrl });
  });

  toggleBtn.addEventListener('click', async () => {
    try {
      clearError();
      const session = await getSession();
      const isRunning = Boolean(session.active);

      if (isRunning) {
        chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' }).catch(() => {});
        statusBadge.textContent = 'Idle';
        statusBadge.classList.remove('live');
        statusBadge.classList.add('idle');
        toggleBtn.textContent = 'Start on this tab';
        tabLabel.textContent = 'Open YouTube, Twitch, or any tab with speech, then start.';
        return;
      }

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        throw new Error('No active tab is available.');
      }

      const response = await chrome.runtime.sendMessage({ type: 'START_CAPTURE', tabId: tab.id });
      if (response && response.ok === false) {
        throw new Error(response.error || 'Could not start capture.');
      }

      statusBadge.textContent = 'Live';
      statusBadge.classList.remove('idle');
      statusBadge.classList.add('live');
      toggleBtn.textContent = 'Stop on this tab';
      tabLabel.textContent = `Listening on tab ${tab.id}.`;
    } catch (error) {
      const message = error?.message || 'Unable to start capture.';
      statusBadge.textContent = 'Error';
      statusBadge.classList.remove('idle', 'live');
      statusBadge.classList.add('error');
      showError(message);
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'SESSION_UPDATED') {
      updateUi().catch(() => {});
    }
  });

  await updateUi();
});
