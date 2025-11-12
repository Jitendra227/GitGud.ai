class SidePanelApp {
  constructor() {

    this.currentReviewData = null;
    this.currentFilter = 'all';
    this.currentSearchTerm = '';
    this.isLoading = false;
    this.currentState = {
      reviewData: null,
      isLoading: false,
      lastError: null,
      tabState: { activeTab: 'overview' }
    };

    this.initialize();
  }

  async initialize() {

    await this.initializeDOM();
    this.initializeEventListeners();
    await this.checkCurrentState();
    await this.restoreState();

  }

  async initializeDOM() {
    if (document.readyState === 'loading') {
      await new Promise(resolve => {
        document.addEventListener('DOMContentLoaded', resolve);
      });
    }

  }

  initializeEventListeners() {

    this.initializeButtonListeners();
    this.initializeTabListeners();
    this.initializeFilterListeners();
    this.initializeSearchListeners();
    this.initializeActionListeners();
  }

  initializeButtonListeners() {
    this.addEventListener('review-btn', 'click', () => {

      this.startReview();
    });
    this.addEventListener('refresh-btn', 'click', () => this.refreshReview());
    this.addEventListener('retry-btn', 'click', () => this.startReview());
    this.addEventListener('settings-btn', 'click', () => this.openSettings());
    this.addEventListener('export-btn', 'click', () => this.exportReview());
  }

  initializeTabListeners() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    tabBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tabName = e.target.getAttribute('data-tab');
        this.switchTab(tabName);
      });
    });
  }

  initializeFilterListeners() {
    const filterBtns = document.querySelectorAll('.filter-btn');
    filterBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.currentFilter = e.target.getAttribute('data-filter');
        this.updateFilterButtons(e.target);
        if (this.currentReviewData) {
          this.displaySuggestions(this.currentReviewData.suggestions || []);
        }
      });
    });
  }

  initializeSearchListeners() {
    const searchInput = document.getElementById('files-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.currentSearchTerm = e.target.value.toLowerCase();
        if (this.currentReviewData) {
          this.displayFilesCompact(this.currentReviewData.files || []);
        }
      });
    }
  }

  initializeActionListeners() {
    this.addEventListener('sort-priority-btn', 'click', () => this.sortSuggestions('priority'));
    this.addEventListener('sort-file-btn', 'click', () => this.sortSuggestions('file'));
    this.addEventListener('expand-all-btn', 'click', () => this.expandAllSuggestions());
    this.addEventListener('collapse-all-btn', 'click', () => this.collapseAllSuggestions());
    this.addEventListener('sort-name-btn', 'click', () => this.sortFiles('name'));
    this.addEventListener('sort-changes-btn', 'click', () => this.sortFiles('changes'));
    this.addEventListener('expand-files-btn', 'click', () => this.expandAllFiles());
    this.addEventListener('collapse-files-btn', 'click', () => this.collapseAllFiles());

    // Quick action buttons
    this.addEventListener('focus-critical-btn', 'click', () => this.focusCriticalIssues());
    this.addEventListener('view-all-files-btn', 'click', () => this.switchTab('files'));
    this.addEventListener('export-review-btn', 'click', () => this.exportReview());
    this.addEventListener('copy-summary-btn', 'click', () => this.copySummary());
  }

  focusCriticalIssues() {
    this.currentFilter = 'critical';
    this.updateFilterButtons(document.querySelector('[data-filter="critical"]'));
    this.switchTab('suggestions');
    if (this.currentReviewData) {
      this.displaySuggestions(this.currentReviewData.suggestions || []);
    }
  }

  async copySummary() {
    if (!this.currentReviewData) return;

    const summary = this.currentReviewData.summary || 'No summary available';
    try {
      await navigator.clipboard.writeText(summary);
      const btn = document.getElementById('copy-summary-btn');
      if (btn) {
        const label = btn.querySelector('.action-label');
        const originalText = label?.textContent || 'Copy Summary';
        if (label) label.textContent = 'Copied!';
        setTimeout(() => {
          if (label) label.textContent = originalText;
        }, 2000);
      }
    } catch (error) {
      console.error('Failed to copy summary:', error);
    }
  }

  addEventListener(elementId, event, handler) {
    const element = document.getElementById(elementId);
    if (element) {
      element.addEventListener(event, handler);
    }
  }

  updateFilterButtons(activeBtn) {
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    activeBtn.classList.add('active');
  }

  async checkCurrentState() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const isPRPage = tab.url?.includes('/pull/') || tab.url?.includes('/compare/');

      console.log('📍 Current page check:', {
        url: tab.url,
        isPRPage,
        tabId: tab.id
      });

      const reviewBtn = document.getElementById('review-btn');
      if (reviewBtn) {
        reviewBtn.disabled = !isPRPage;
        if (!isPRPage) {
          reviewBtn.title = 'Please navigate to a GitHub Pull Request page';
        }
      }

      if (!isPRPage) {
        this.showError('Please navigate to a GitHub Pull Request page to use extension features.');
      }
    } catch (error) {
      console.error('❌ State check failed:', error);
      this.showError('Unable to check current page state');
    }
  }

  setState(newState) {

    this.currentState = { ...this.currentState, ...newState };

    if ('isLoading' in newState) {
      this.isLoading = newState.isLoading;
    }
    if ('reviewData' in newState) {
      this.currentReviewData = newState.reviewData;
    }

    this.updateUI();
  }

  updateUI() {
    const empty = document.getElementById('empty-state');
    const loading = document.getElementById('loading-state');
    const results = document.getElementById('review-results');
    const errorState = document.getElementById('error-state');
    const reviewBtn = document.getElementById('review-btn');
    const errorMsg = document.getElementById('error-message');

    console.log('🎨 Updating UI. State:', {
      isLoading: this.isLoading,
      hasError: !!this.currentState.lastError,
      hasData: !!this.currentReviewData
    });

    // Hide all
    empty.classList.add('hidden');
    loading.classList.add('hidden');
    results.classList.add('hidden');
    errorState.classList.add('hidden');
    reviewBtn.textContent = 'Start Review';
    reviewBtn.disabled = this.isLoading;

    if (this.isLoading) {

      loading.classList.remove('hidden');
      reviewBtn.textContent = 'Reviewing...';
    } else if (this.currentState.lastError) {

      errorState.classList.remove('hidden');
      errorMsg.textContent = this.currentState.lastError;
      reviewBtn.textContent = 'Start Review';
    } else if (this.currentReviewData) {

      results.classList.remove('hidden');
      reviewBtn.textContent = 'Rerun Review';
    } else {

      empty.classList.remove('hidden');
    }
  }

  async startReview() {


    try {

      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];

      if (!tab || !tab.id) {
        throw new Error('Could not get active tab ID.');
      }

      const tabId = tab.id;



      this.setState({
        isLoading: true,
        lastError: null,
        reviewData: null
      });




      const response = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          console.error('⏰ Message timeout after 30 seconds');
          reject(new Error('Request timed out after 30 seconds'));
        }, 30000);

        chrome.runtime.sendMessage({
          action: "startReview",
          tabId: tabId
        }, (response) => {
          clearTimeout(timeout);


          if (chrome.runtime.lastError) {
            console.error('❌ Runtime error:', chrome.runtime.lastError);
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      });



      if (!response) {
        throw new Error('No response received from background service worker.');
      }

      if (response.success) {



        this.setState({
          isLoading: false,
          reviewData: response.reviewData
        });

        await this.displayReviewResults(response.reviewData);

        if (response.warning) {
          console.warn('⚠️ Warning:', response.warning);
        }
      } else {
        console.error('❌ Review failed:', response.error);
        throw new Error(response.error || 'Review failed');
      }

    } catch (error) {
      console.error('💥 Review process error:', error);
      console.error('Error stack:', error.stack);

      this.setState({
        isLoading: false,
        lastError: error.message
      });
    }
  }

  async displayReviewResults(data) {

    console.log('📊 Data received:', {
      filesCount: data.files?.length || 0,
      suggestionsCount: data.suggestions?.length || 0,
      hasSummary: !!data.summary,
      hasMetrics: !!data.metrics
    });

    this.setElementVisibility('empty-state', false);
    this.setElementVisibility('loading-state', false);
    this.setElementVisibility('error-state', false);
    this.setElementVisibility('review-results', true);

    this.updateReviewButtonState(false, 'Re-analyze');

    // Render all sections
    this.displayFileRecommendations(data.files || [], data.suggestions || []);
    this.updateQualityAndRisk(data);
    this.updateTimeEstimates(data.timeEstimate || {});
    this.updateMetrics(data.metrics || {});
    this.displaySummary(data.summary || '');
    this.displayQuickStats(data.files || [], data.suggestions || []);
    this.displaySuggestions(data.suggestions || []);
    this.displayFilesCompact(data.files || []);
    this.displayCodeReviewStats(data);

    // Ensure overview tab is active by default
    this.switchTab('overview');

    // Show export button
    const exportBtn = document.getElementById('export-btn');
    if (exportBtn) {
      exportBtn.style.display = 'inline-block';
    }



  }

  exportReview() {
    if (!this.currentReviewData) {
      console.warn('No review data to export');
      return;
    }

    const data = this.currentReviewData;
    const exportData = {
      timestamp: new Date().toISOString(),
      prInfo: data.prInfo,
      summary: data.summary,
      qualityScore: data.qualityScore,
      riskAssessment: data.riskAssessment,
      metrics: data.metrics,
      suggestions: data.suggestions || [],
      files: data.files || []
    };

    // Create markdown export
    let markdown = `# Code Review Report\n\n`;
    markdown += `**Generated:** ${new Date(exportData.timestamp).toLocaleString()}\n\n`;

    if (exportData.prInfo) {
      markdown += `**Repository:** ${exportData.prInfo.repoOwner}/${exportData.prInfo.repoName}\n`;
      markdown += `**PR:** #${exportData.prInfo.prNumber}\n\n`;
    }

    markdown += `## Summary\n\n${exportData.summary}\n\n`;
    markdown += `**Quality Score:** ${exportData.qualityScore}/100\n`;
    markdown += `**Risk Level:** ${exportData.riskAssessment?.toUpperCase() || 'UNKNOWN'}\n\n`;

    if (exportData.metrics) {
      markdown += `## Metrics\n\n`;
      markdown += `- Files Analyzed: ${exportData.metrics.filesAnalyzed || 0}\n`;
      markdown += `- Total Suggestions: ${exportData.metrics.suggestionsCount || 0}\n`;
      markdown += `- Critical Issues: ${exportData.metrics.criticalIssues || 0}\n`;
      markdown += `- Improvements: ${exportData.metrics.improvements || 0}\n\n`;
    }

    if (exportData.suggestions && exportData.suggestions.length > 0) {
      markdown += `## Suggestions\n\n`;

      // Group by file
      const grouped = {};
      exportData.suggestions.forEach(s => {
        const file = s.file || 'General';
        if (!grouped[file]) grouped[file] = [];
        grouped[file].push(s);
      });

      Object.entries(grouped).forEach(([fileName, suggestions]) => {
        markdown += `### ${fileName}\n\n`;
        suggestions.forEach((s, idx) => {
          markdown += `#### ${idx + 1}. ${s.title}\n\n`;
          markdown += `- **Severity:** ${s.severity}\n`;
          markdown += `- **Category:** ${s.category || 'N/A'}\n`;
          if (s.lineNumber) {
            markdown += `- **Line:** ${s.lineNumber}\n`;
          }
          markdown += `\n${s.description}\n\n`;
          if (s.lineContent) {
            markdown += `\`\`\`\n${s.lineContent}\n\`\`\`\n\n`;
          }
        });
      });
    }

    // Create and download file
    const blob = new Blob([markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `code-review-${Date.now()}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);


  }

  updateReviewButtonState(disabled, label) {
    const reviewBtn = document.getElementById('review-btn');
    if (reviewBtn) {
      reviewBtn.disabled = disabled;
      if (label) reviewBtn.textContent = label;
    }
  }

  displayFileRecommendations(files, suggestions) {
    const container = document.getElementById('file-recommendations');
    if (!container) return;

    if (files.length === 0) {
      container.innerHTML = '<div class="empty-message">No files analyzed</div>';
      return;
    }

    // Create priority cards for files
    const filesWithPriority = files.map(file => {
      const fileSuggestions = suggestions.filter(s => s.file === file.name);
      const criticalCount = fileSuggestions.filter(s => s.type === 'critical').length;
      const improvementCount = fileSuggestions.filter(s => s.type === 'improvement').length;

      return {
        ...file,
        suggestions: fileSuggestions,
        criticalCount,
        improvementCount,
        priorityScore: criticalCount * 100 + improvementCount * 10
      };
    }).sort((a, b) => b.priorityScore - a.priorityScore).slice(0, 5);

    container.innerHTML = filesWithPriority.map(file => {
      const lineData = file.lineData || [];
      const codePreview = lineData.slice(0, 3).map(line => {
        const marker = line.isAddition ? '+' : line.isDeletion ? '-' : ' ';
        const lineNum = line.lineNumber || '';
        const text = line.text ? line.text.substring(0, 80) : '';
        return `${marker} ${lineNum}: ${text}`;
      }).join('\n');

      return `
      <div class="file-recommendation-card ${file.criticalCount > 0 ? 'critical' : file.improvementCount > 0 ? 'warning' : 'success'}">
        <div class="file-recommendation-header">
          <div class="file-recommendation-name">
            <a href="#" class="file-link" data-file="${this.escapeHtml(file.name)}" title="Click to view file on GitHub">
              ${this.escapeHtml(file.name)}
            </a>
          </div>
          <div class="file-recommendation-stats">
            ${file.criticalCount > 0 ? `<div class="file-recommendation-stat critical">${file.criticalCount} critical</div>` : ''}
            ${file.improvementCount > 0 ? `<div class="file-recommendation-stat improvement">${file.improvementCount} improvements</div>` : ''}
            ${file.suggestions.length === 0 ? `<div class="file-recommendation-stat positive">No issues</div>` : ''}
          </div>
        </div>
        <div class="file-recommendation-preview">
          <div class="file-stats-line">+${file.added || 0} -${file.deleted || 0} | ${file.changes || 0} changes</div>
          ${codePreview ? `
          <div class="file-code-preview">
            <pre><code>${this.escapeHtml(codePreview)}</code></pre>
          </div>
          ` : ''}
        </div>
      </div>
    `;
    }).join('');

    container.querySelectorAll('.file-link').forEach(link => {
      link.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const fileName = link.getAttribute('data-file');
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab && tab.url) {
            const url = new URL(tab.url);
            url.hash = `#diff-${this.hashCode(fileName)}`;
            await chrome.tabs.update(tab.id, { url: url.toString() });
          }
        } catch (error) {
          console.error('Failed to navigate to file:', error);
        }
      });
    });
  }

  updateQualityAndRisk(data) {
    const qualityScore = data.qualityScore || 0;
    const riskAssessment = data.riskAssessment || 'low';

    const scoreElement = document.getElementById('quality-score');
    const progressFill = document.getElementById('quality-progress');

    if (scoreElement) scoreElement.textContent = qualityScore;
    if (progressFill) {
      progressFill.style.width = `${qualityScore}%`;
      progressFill.className = `progress-fill ${qualityScore >= 80 ? 'excellent' :
        qualityScore >= 60 ? 'good' :
          qualityScore >= 40 ? 'fair' : 'poor'
        }`;
    }

    const riskLevel = document.getElementById('risk-level');
    const riskIcon = document.getElementById('risk-icon');
    const riskDescription = document.getElementById('risk-description');

    if (riskLevel) {
      riskLevel.textContent = riskAssessment.toUpperCase();
      riskLevel.className = `risk-value risk-${riskAssessment}`;
    }

    if (riskIcon) {
      riskIcon.textContent = riskAssessment === 'high' ? '🔴' :
        riskAssessment === 'medium' ? '🟡' : '🟢';
    }

    if (riskDescription) {
      riskDescription.textContent = riskAssessment === 'high' ?
        'Critical issues need immediate attention' :
        riskAssessment === 'medium' ? 'Some improvements recommended' :
          'Code quality looks good';
    }
  }

  updateTimeEstimates(timeEstimate) {
    this.setElementText('review-time', timeEstimate.reviewTime || '5-10 min');
    this.setElementText('fix-time', timeEstimate.fixTime || '0-5 min');
    this.setElementText('total-time', timeEstimate.totalTime || '5-15 min');
  }

  updateMetrics(metrics) {
    this.setElementText('files-count', metrics.filesAnalyzed || 0);
    this.setElementText('suggestions-count', metrics.suggestionsCount || 0);
    this.setElementText('critical-count', metrics.criticalIssues || 0);
    this.setElementText('improvement-count', metrics.improvements || 0);
  }

  setElementText(elementId, text) {
    const element = document.getElementById(elementId);
    if (element) element.textContent = text;
  }

  displaySummary(summary) {
    const summaryContent = document.getElementById('summary-content');
    if (!summaryContent) return;

    const htmlSummary = summary
      .replace(/### (.*$)/gim, '<h3>$1</h3>')
      .replace(/## (.*$)/gim, '<h2>$1</h2>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');

    summaryContent.innerHTML = htmlSummary;
  }

  displayQuickStats(files, suggestions) {
    const container = document.getElementById('quick-stats');
    if (!container) return;

    const securityCount = suggestions.filter(s => s.category === 'security').length;
    const performanceCount = suggestions.filter(s => s.category === 'performance').length;
    const bestPracticesCount = suggestions.filter(s => s.category === 'best-practices').length;
    const maintainabilityCount = suggestions.filter(s => s.category === 'maintainability').length;

    const stats = [
      { icon: '🔒', value: securityCount, label: 'Security' },
      { icon: '⚡', value: performanceCount, label: 'Performance' },
      { icon: '🎯', value: bestPracticesCount, label: 'Best Practices' },
      { icon: '🔧', value: maintainabilityCount, label: 'Maintainability' }
    ].filter(stat => stat.value > 0);

    if (stats.length === 0) {
      container.innerHTML = `
        <div class="quick-stat">
          <span class="quick-stat-icon">✅</span>
          <span class="quick-stat-label">No issues found</span>
        </div>
      `;
      return;
    }

    container.innerHTML = stats.map(stat => `
      <div class="quick-stat">
        <span class="quick-stat-icon">${stat.icon}</span>
        <span class="quick-stat-value">${stat.value}</span>
        <span class="quick-stat-label">${stat.label}</span>
      </div>
    `).join('');
  }

  displaySuggestions(suggestions) {
    const container = document.getElementById('suggestions-list');
    if (!container) {
      console.error('❌ Suggestions container not found!');
      return;
    }



    let filteredSuggestions = suggestions;
    if (this.currentFilter !== 'all') {
      filteredSuggestions = suggestions.filter(s => s.type === this.currentFilter);
    }

    this.setElementText('filtered-count', filteredSuggestions.length);
    this.setElementText('total-count', suggestions.length);

    if (filteredSuggestions.length === 0) {
      container.innerHTML = `
        <div class="empty-suggestions">
          <div class="icon">🎉</div>
          <h3>No Suggestions Found</h3>
          <p>Your code looks great! No issues detected.</p>
        </div>
      `;
      return;
    }

    // Group by file
    const grouped = {};
    filteredSuggestions.forEach(s => {
      const key = s.file || 'General';
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(s);
    });

    container.innerHTML = Object.entries(grouped).map(([fileName, fileSuggestions]) => `
      <div class="file-suggestion-section">
        <div class="file-suggestion-header">
          <div class="file-suggestion-name">${this.escapeHtml(fileName)}</div>
          <div class="file-suggestion-count">${fileSuggestions.length}</div>
        </div>
        <div class="file-suggestions-content">
          ${fileSuggestions.map((s, idx) => {
      const lineNumber = s.lineNumber;
      const lineContent = s.lineContent;
      const hasLineInfo = lineNumber !== null && lineNumber !== undefined;

      return `
            <div class="suggestion ${s.type || 'improvement'}" data-suggestion-id="${idx}">
              <div class="suggestion-header">
                <div class="suggestion-title-row">
                  <div class="suggestion-title">${this.escapeHtml(s.title)}</div>
                  <div class="suggestion-actions">
                    ${hasLineInfo ? `
                      <button class="action-btn-small goto-line-btn" data-file="${this.escapeHtml(fileName)}" data-line="${lineNumber}" title="Jump to line ${lineNumber} in GitHub">
                        <span class="btn-icon">📍</span>
                        <span class="btn-text">Go to Line</span>
                      </button>
                    ` : ''}
                    <button class="action-btn-small copy-suggestion-btn" data-suggestion="${idx}" title="Copy suggestion to clipboard">
                      <span class="btn-icon">📋</span>
                      <span class="btn-text">Copy</span>
                    </button>
                    <button class="action-btn-small dismiss-suggestion-btn" data-suggestion="${idx}" title="Dismiss this suggestion">
                      <span class="btn-icon">✕</span>
                      <span class="btn-text">Dismiss</span>
                    </button>
                  </div>
                </div>
                <div class="suggestion-meta">
                  <div class="file-path-badge-inline">
                    <span class="file-icon">📄</span>
                    <span class="file-path-text">${this.escapeHtml(fileName)}</span>
                    ${hasLineInfo ? `<span class="line-number-inline">:${lineNumber}</span>` : ''}
                  </div>
                  <div class="meta-badges">
                    <div class="severity-indicator severity-${(s.severity || 'medium').toLowerCase()}">${s.severity || 'MEDIUM'}</div>
                    ${s.category ? `<span class="category-badge category-${s.category}">${s.category}</span>` : ''}
                  </div>
                </div>
              </div>
              ${hasLineInfo && lineContent ? `
                <div class="suggestion-line-info">
                  <div class="line-info-header">
                    <div class="line-number-badge">Line ${lineNumber}</div>
                    <button class="copy-line-btn" data-content="${this.escapeHtml(lineContent)}" title="Copy code snippet">
                      📋 Copy
                    </button>
                  </div>
                  <div class="line-content-preview">
                    <code>${this.escapeHtml(lineContent)}</code>
                  </div>
                </div>
              ` : ''}
              <div class="suggestion-desc">${this.escapeHtml(s.description)}</div>
            </div>
          `;
    }).join('')}
        </div>
      </div>
    `).join('');

    // Add click handlers for file headers
    document.querySelectorAll('.file-suggestion-header').forEach(header => {
      header.addEventListener('click', () => {
        const content = header.nextElementSibling;
        if (content) {
          content.classList.toggle('collapsed');
        }
      });
    });

    // Add click handlers for "goto line" buttons
    document.querySelectorAll('.goto-line-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const fileName = btn.getAttribute('data-file');
        const lineNumber = btn.getAttribute('data-line');

        try {
          // Get current tab
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab && tab.url) {
            const url = new URL(tab.url);
            url.hash = '';
            url.hash = `#diff-${this.hashCode(fileName)}R${lineNumber}`;

            // Update the tab
            await chrome.tabs.update(tab.id, { url: url.toString() });
            chrome.tabs.sendMessage(tab.id, {
              action: 'scrollToLine',
              fileName: fileName,
              lineNumber: parseInt(lineNumber, 10)
            }).catch(err => {
              console.error('Failed to send scroll message:', err);
            });
          }
        } catch (error) {
          console.error('Failed to navigate to line:', error);
        }
      });
    });

    // Add click handlers for copy suggestion buttons
    document.querySelectorAll('.copy-suggestion-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const suggestionId = btn.getAttribute('data-suggestion');
        const suggestionCard = btn.closest('.suggestion');
        if (suggestionCard) {
          const title = suggestionCard.querySelector('.suggestion-title')?.textContent || '';
          const desc = suggestionCard.querySelector('.suggestion-desc')?.textContent || '';
          const file = suggestionCard.querySelector('.file-path-text')?.textContent || '';
          const line = suggestionCard.querySelector('.line-number-badge')?.textContent || '';

          const textToCopy = `${title}\n\nFile: ${file}${line ? ` (${line})` : ''}\n\n${desc}`;

          try {
            await navigator.clipboard.writeText(textToCopy);
            const icon = btn.querySelector('.btn-icon');
            const text = btn.querySelector('.btn-text');
            if (icon) icon.textContent = '✓';
            if (text) text.textContent = 'Copied!';
            btn.style.color = '#3fb950';
            setTimeout(() => {
              if (icon) icon.textContent = '📋';
              if (text) text.textContent = 'Copy';
              btn.style.color = '';
            }, 2000);
          } catch (error) {
            console.error('Failed to copy:', error);
          }
        }
      });
    });

    // Add click handlers for copy line buttons
    document.querySelectorAll('.copy-line-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const content = btn.getAttribute('data-content');

        try {
          await navigator.clipboard.writeText(content);
          btn.textContent = '✓ Copied';
          setTimeout(() => {
            btn.textContent = '📋 Copy';
          }, 2000);
        } catch (error) {
          console.error('Failed to copy:', error);
        }
      });
    });

    // Add click handlers for dismiss buttons
    document.querySelectorAll('.dismiss-suggestion-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const suggestionCard = btn.closest('.suggestion');
        if (suggestionCard) {
          suggestionCard.style.opacity = '0.5';
          suggestionCard.style.textDecoration = 'line-through';
          const icon = btn.querySelector('.btn-icon');
          const text = btn.querySelector('.btn-text');
          if (icon) icon.textContent = '✓';
          if (text) text.textContent = 'Dismissed';
          btn.disabled = true;
        }
      });
    });
  }

  displayFilesCompact(files) {
    const container = document.getElementById('files-list');
    if (!container) return;

    let filteredFiles = files;
    if (this.currentSearchTerm) {
      filteredFiles = files.filter(file =>
        file.name.toLowerCase().includes(this.currentSearchTerm)
      );
    }

    this.setElementText('visible-files-count', filteredFiles.length);
    this.setElementText('total-files-count', files.length);

    if (filteredFiles.length === 0) {
      container.innerHTML = '<div class="empty-message">No files found</div>';
      return;
    }

    container.innerHTML = filteredFiles.map(file => {
      const lineData = file.lineData || [];
      const codePreview = lineData.slice(0, 5).map(line => {
        const marker = line.isAddition ? '+' : line.isDeletion ? '-' : ' ';
        const lineNum = line.lineNumber || '';
        const text = line.text ? line.text.substring(0, 100) : '';
        return `${marker} ${lineNum}: ${text}`;
      }).join('\n');

      return `
      <div class="file-item-compact">
        <div class="file-header-compact">
          <div class="file-name-compact">
            <a href="#" class="file-link-compact" data-file="${this.escapeHtml(file.name)}" title="Click to view file on GitHub">
              ${this.escapeHtml(file.name)}
            </a>
          </div>
          <div class="file-stats-compact">
            <span>+${file.added || 0}</span>
            <span>-${file.deleted || 0}</span>
            <span>${file.changes || 0} changes</span>
          </div>
        </div>
        <div class="file-content-compact collapsed">
          <div class="file-path">${this.escapeHtml(file.path || file.name)}</div>
          <div class="file-language-badge">${file.language || 'Unknown'}</div>
          ${codePreview ? `
          <div class="file-code-preview-compact">
            <pre><code>${this.escapeHtml(codePreview)}</code></pre>
          </div>
          ` : ''}
        </div>
      </div>
    `;
    }).join('');

    // Add click handlers for file links
    container.querySelectorAll('.file-link-compact').forEach(link => {
      link.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const fileName = link.getAttribute('data-file');
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab && tab.url) {
            const url = new URL(tab.url);
            url.hash = `#diff-${this.hashCode(fileName)}`;
            await chrome.tabs.update(tab.id, { url: url.toString() });
          }
        } catch (error) {
          console.error('Failed to navigate to file:', error);
        }
      });
    });

    // Add click handlers
    document.querySelectorAll('.file-header-compact').forEach(header => {
      header.addEventListener('click', () => {
        const content = header.nextElementSibling;
        if (content) {
          content.classList.toggle('collapsed');
        }
      });
    });
  }

  displayCodeReviewStats(data) {
    const suggestions = data.suggestions || [];
    const files = data.files || [];

    // Calculate additional stats
    const byCategory = {};
    const bySeverity = {};

    suggestions.forEach(s => {
      const cat = s.category || 'other';
      const sev = s.severity || 'MEDIUM';
      byCategory[cat] = (byCategory[cat] || 0) + 1;
      bySeverity[sev] = (bySeverity[sev] || 0) + 1;
    });

    console.log('📊 Code Review Stats:', {
      totalSuggestions: suggestions.length,
      byCategory,
      bySeverity,
      filesAnalyzed: files.length
    });
  }

  switchTab(tabName) {


    // Don't switch to insights tab if it doesn't exist
    if (tabName === 'insights') {
      tabName = 'overview';
    }

    // Update tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    const activeTabBtn = document.querySelector(`[data-tab="${tabName}"]`);
    if (activeTabBtn) {
      activeTabBtn.classList.add('active');
    }

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.remove('active');
    });
    const activeTabContent = document.getElementById(`${tabName}-tab`);
    if (activeTabContent) {
      activeTabContent.classList.add('active');
    }

    this.currentState.tabState.activeTab = tabName;
  }

  sortSuggestions() { }
  expandAllSuggestions() {
    document.querySelectorAll('.file-suggestions-content.collapsed').forEach(el => {
      el.classList.remove('collapsed');
    });
  }
  collapseAllSuggestions() {
    document.querySelectorAll('.file-suggestions-content:not(.collapsed)').forEach(el => {
      el.classList.add('collapsed');
    });
  }

  sortFiles() { }
  expandAllFiles() {
    document.querySelectorAll('.file-content-compact.collapsed').forEach(el => {
      el.classList.remove('collapsed');
    });
  }
  collapseAllFiles() {
    document.querySelectorAll('.file-content-compact:not(.collapsed)').forEach(el => {
      el.classList.add('collapsed');
    });
  }

  refreshReview() {
    this.startReview();
  }

  async openSettings() {
    try {
      await chrome.runtime.openOptionsPage();
    } catch (error) {
      console.error('Failed to open settings:', error);
    }
  }

  setElementVisibility(elementId, isVisible) {
    const element = document.getElementById(elementId);
    if (element) {
      element.classList.toggle('hidden', !isVisible);
    }
  }

  showError(message) {

    this.setElementVisibility('empty-state', false);
    this.setElementVisibility('review-results', false);
    this.setElementVisibility('loading-state', false);
    this.setElementVisibility('error-state', true);

    const errorMessage = document.getElementById('error-message');
    if (errorMessage) errorMessage.textContent = message;

    const reviewBtn = document.getElementById('review-btn');
    if (reviewBtn) {
      reviewBtn.disabled = false;
      reviewBtn.textContent = 'Start Review';
    }
  }

  async saveState() { }
  async restoreState() { }

  escapeHtml(unsafe) {
    if (!unsafe) return '';
    return String(unsafe)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  hashCode(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36);
  }
}

const sidePanelApp = new SidePanelApp();
