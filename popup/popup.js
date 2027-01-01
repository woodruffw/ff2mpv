(() => {
  const PROFILES = 'profiles';
  const PLAY_TAB = 'playTab';
  const TITLE = 'Play in MPV';

  const play = async (profileId) => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.runtime.sendMessage({
        type: PLAY_TAB,
        tab: { id: tab.id, url: tab.url },
        profileId,
      });
    } catch (error) {
      console.error('Unable to play the current tab:', error);
    }
    window.close();
  };

  const createButton = (name, profileId) => {
    const button = document.createElement('button');
    button.classList.add('profile');
    button.textContent = name;
    button.addEventListener('click', () => play(profileId));
    return button;
  };

  const load = async () => {
    const profiles = (await chrome.storage.sync.get(PROFILES))[PROFILES] || [];
    const buttons = profiles.map(({ id, name }) => createButton(name, id));

    // Same order as the context menu, where the first entry has no arguments
    document.getElementById('profiles').replaceChildren(createButton(TITLE), ...buttons);
  };

  window.addEventListener('load', load);
})();
