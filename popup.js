class PopupApp {
  constructor() {
    this.initialize();
  }

  async initialize() {
    await this.initializeDOM();
    this.setupEventListeners();
    await this.loadStatsSafely();
    await this.checkCurrentPageSafely();
  }

  async initializeDOM() {
    if (document.readyState === 'loading') {
      await new Promise(resolve => {
        document.addEventListener('DOMContentLoaded', resolve);
      });
    }
  }

  setupEventListeners() {
    document.getElementById('open-sidepanel').addEventListener('click', () => {
      // Call the correct, direct handler
      this.handleOpenSidePanelClick();
    });
    document.getElementById('settings-btn').addEventListener('click', () => {
      this.openSettings();
    });
  }

  async handleOpenSidePanelClick() {
    try {
      // 1. Get the currently active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = tab?.id;
      const tabUrl = tab?.url;

      // 2. Perform necessary URL validation before opening
      if (!tabUrl?.includes('github.com')) {
        this.showStatus('Please navigate to a GitHub repository', 'error');
        return;
      }

      if (!tabUrl?.includes('/pull/') && !tabUrl?.includes('/compare/')) {
        this.showStatus('Please navigate to a GitHub Pull Request or Compare page', 'error');
        return;
      }

      if (tabId) {
        await chrome.sidePanel.open({ tabId: tabId });
        window.close();
      } else {
        this.showStatus('Could not determine active tab.', 'error');
      }
    } catch (error) {
      console.error('Failed to open side panel directly:', error);
      await chrome.runtime.sendMessage({ action: "configureSidePanel" });
      this.showStatus('Failed to open review panel', 'error');
    }
  }

  async openSettings() {
    try {
      await chrome.runtime.openOptionsPage();
      window.close();
    } catch (error) {
      console.error('Failed to open settings:', error);
      this.showStatus('Failed to open settings', 'error');
    }
  }


  async loadStatsSafely() {
    try {
      await this.loadStats();
    } catch (error) {
      console.error('Failed to load stats:', error);
    }
  }

  async checkCurrentPageSafely() {
    try {
      await this.checkCurrentPage();
    } catch (error) {
      console.error('Failed to check current page:', error);
    }
  }

  async loadStats() {
    try {
      const result = await chrome.storage.local.get(['usageStats']);
      const stats = result.usageStats || {
        reviewsCompleted: 0,
        totalFilesAnalyzed: 0
      };

      document.getElementById('reviews-count').textContent = stats.reviewsCompleted || 0;
      document.getElementById('files-count').textContent = stats.totalFilesAnalyzed || 0;
    } catch (error) {
      console.error('Failed to load stats:', error);
    }
  }

  async checkCurrentPage() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const isPRPage = tab.url?.includes('/pull/') || tab.url?.includes('/compare/');

      const openBtn = document.getElementById('open-sidepanel');
      if (openBtn) {
        if (!isPRPage) {
          openBtn.disabled = true;
          openBtn.title = 'Navigate to a GitHub Pull Request page to enable';
          this.showStatus('Go to a GitHub PR page to start reviewing', 'info');
        } else {
          openBtn.disabled = false;
          openBtn.title = 'Open Review panel';
          this.hideStatus();
        }
      }
    } catch (error) {
      console.error('Failed to check current page:', error);
    }
  }

  showStatus(message, type = 'info') {
    const statusElement = document.getElementById('status-message');
    if (statusElement) {
      statusElement.textContent = message;
      statusElement.className = `status ${type}`;
      statusElement.classList.remove('hidden');
    }
  }

  hideStatus() {
    const statusElement = document.getElementById('status-message');
    if (statusElement) {
      statusElement.classList.add('hidden');
    }
  }
}

const popupApp = new PopupApp();