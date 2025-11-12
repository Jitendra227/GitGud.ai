class ContentApp {
  constructor() {

    this.currentPR = this.getPRInfo();
    this.observer = null;
    this.initialize();
  }

  initialize() {
    if (this.currentPR.isPRPage) {
      this.setupMessageListener();
      this.setupObserver();
    }
  }

  setupMessageListener() {
    chrome.runtime.onMessage.addListener(
      (request, sender, sendResponse) => this.handleMessage(request, sender, sendResponse)
    );

  }

  setupObserver() {
    const targetNode = document.getElementById('files');
    if (targetNode) {
      this.observer = new MutationObserver(this.handleMutations.bind(this));
      this.observer.observe(targetNode, { childList: true, subtree: true });

    }
  }

  handleMutations(mutationsList) {
    // Placeholder for DOM change logic if needed, currently not used
  }

  handleMessage(request, sender, sendResponse) {


    // Handle ping for connection check
    if (request.action === "ping") {
      sendResponse({ success: true, ready: true });
      return false;
    }

    if (request.action === "getCodeData") {


      (async () => {
        try {
          const codeData = await this.scrapeCodeChanges();
          console.log('✅ Code data scraped:', {
            filesCount: codeData.files?.length,
            totalChanges: codeData.totalChanges,
            structure: Object.keys(codeData)
          });

          sendResponse({
            success: true,
            codeData: codeData
          });

        } catch (error) {
          console.error('❌ Error scraping code data:', error);
          sendResponse({
            success: false,
            error: error.message || 'Failed to scrape code data from page.'
          });
        }
      })();

      return true; // Keep channel open for async response
    }

    if (request.action === "scrollToLine") {

      this.scrollToLine(request.fileName, request.lineNumber);
      sendResponse({ success: true });
      return false;
    }

    if (request.action === "analyzeWithAI") {


      (async () => {
        try {
          if (window.huggingFaceService) {
            const analysis = await window.huggingFaceService.analyzeCodeWithAI(request.codeData);
            sendResponse({
              success: true,
              analysis: analysis
            });
          } else {
            throw new Error('AI service not available');
          }
        } catch (error) {
          console.error('❌ AI analysis error:', error);
          sendResponse({
            success: false,
            error: error.message
          });
        }
      })();

      return true; // Keep channel open for async response
    }

    return false;
  }

  scrollToLine(fileName, lineNumber) {
    try {
      // Try to find the line element
      const lineElements = document.querySelectorAll('.blob-num, [data-line-number]');
      for (const elem of lineElements) {
        const numText = elem.textContent.trim();
        const numMatch = numText.match(/(\d+)/);
        if (numMatch && parseInt(numMatch[1], 10) === lineNumber) {
          elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
          // Highlight the line briefly
          const row = elem.closest('tr, .blob-wrapper');
          if (row) {
            row.style.backgroundColor = 'rgba(255, 200, 0, 0.3)';
            setTimeout(() => {
              row.style.backgroundColor = '';
            }, 2000);
          }
          return;
        }
      }
    } catch (error) {
      console.error('Failed to scroll to line:', error);
    }
  }

  getPRInfo() {
    const url = window.location.href;
    const prMatch = url.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
    const compareMatch = url.match(/github\.com\/([^/]+)\/([^/]+)\/compare\/([^?]+)/);

    if (prMatch) {
      return {
        isPRPage: true,
        repoOwner: prMatch[1],
        repoName: prMatch[2],
        prNumber: prMatch[3],
        url: url
      };
    } else if (compareMatch) {
      return {
        isPRPage: true,
        repoOwner: compareMatch[1],
        repoName: compareMatch[2],
        prNumber: 'Compare: ' + compareMatch[3],
        url: url
      };
    }

    return { isPRPage: false, url: url };
  }

  async scrapeCodeChanges() {


    const files = [];
    let rawCode = '';
    let totalChanges = 0;

    await new Promise(resolve => setTimeout(resolve, 500));

    const selectors = [
      '.file.js-details-container',
      '[data-tagsearch-path]',
      '.file-diff-split',
      '.js-file'
    ];

    let fileContainers = [];
    for (const selector of selectors) {
      fileContainers = document.querySelectorAll(selector);
      if (fileContainers.length > 0) {

        break;
      }
    }

    if (fileContainers.length === 0) {
      console.warn('⚠️ No file containers found. Trying alternative approach...');

      // Alternative: look for file headers
      const fileHeaders = document.querySelectorAll('.file-header');


      if (fileHeaders.length === 0) {
        // Return empty but valid structure
        return {
          files: [],
          rawCode: '',
          totalChanges: 0,
          prInfo: this.currentPR,
          warning: 'No code changes found on this page. Make sure you are on the "Files changed" tab.'
        };
      }
    }



    fileContainers.forEach((container, index) => {
      try {
        // Try multiple selectors for file name
        let fileNameElement =
          container.querySelector('.file-info a[title]') ||
          container.querySelector('[data-path]') ||
          container.querySelector('.file-header [title]');

        if (!fileNameElement) {
          console.warn(`⚠️ No file name found for container ${index}`);
          return;
        }

        const fileName =
          fileNameElement.getAttribute('title') ||
          fileNameElement.getAttribute('data-path') ||
          fileNameElement.textContent.trim();

        if (!fileName) {
          console.warn(`⚠️ Empty file name for container ${index}`);
          return;
        }



        const language = this.getFileLanguage(fileName);
        const isCodeFile = this.isCodeFile(fileName);

        const lines = [];
        const lineData = [];
        let addedLines = 0;
        let deletedLines = 0;

        const diffLineSelectors = [
          '.blob-code',
          '[data-code-marker]',
          '.diff-line'
        ];

        let diffLines = [];
        for (const selector of diffLineSelectors) {
          diffLines = container.querySelectorAll(selector);
          if (diffLines.length > 0) break;
        }



        // Try to find line number cells
        const lineNumberCells = container.querySelectorAll('.blob-num, .diff-table .blob-num, [data-line-number]');

        diffLines.forEach((line, index) => {
          const lineText = line.textContent.trim();
          if (lineText) {
            // Try to extract line number
            let lineNumber = null;
            const lineRow = line.closest('tr, .blob-wrapper');
            if (lineRow) {
              const numCell = lineRow.querySelector('.blob-num, [data-line-number]');
              if (numCell) {
                const numText = numCell.textContent.trim();
                const numMatch = numText.match(/(\d+)/);
                if (numMatch) {
                  lineNumber = parseInt(numMatch[1], 10);
                }
              }
            }

            // Check if it's an addition or deletion
            const isAddition = line.classList.contains('blob-code-addition') ||
              line.getAttribute('data-code-marker') === '+' ||
              line.closest('.blob-code-addition') !== null;
            const isDeletion = line.classList.contains('blob-code-deletion') ||
              line.getAttribute('data-code-marker') === '-' ||
              line.closest('.blob-code-deletion') !== null;

            if (isAddition) addedLines++;
            if (isDeletion) deletedLines++;

            lines.push(lineText);
            lineData.push({
              text: lineText,
              lineNumber: lineNumber,
              isAddition: isAddition,
              isDeletion: isDeletion,
              index: index
            });
            rawCode += lineText + '\n';
          }
        });

        const fileChanges = addedLines + deletedLines;
        totalChanges += fileChanges;

        files.push({
          name: fileName,
          path: fileName,
          language: language,
          isCodeFile: isCodeFile,
          lines: lines,
          lineData: lineData,
          added: addedLines,
          deleted: deletedLines,
          removed: deletedLines,
          changes: fileChanges
        });

      } catch (error) {
        console.error(`❌ Error processing file container ${index}:`, error);
      }
    });



    const result = {
      files: files,
      rawCode: rawCode,
      totalChanges: totalChanges,
      prInfo: this.currentPR
    };

    console.log('📦 Final code data structure:', {
      filesCount: result.files.length,
      totalChanges: result.totalChanges,
      prInfo: result.prInfo,
      sampleFile: result.files[0]
    });

    return result;
  }

  getFileLanguage(fileName) {
    const extension = fileName.split('.').pop().toLowerCase();
    const languageMap = {
      'js': 'javascript',
      'jsx': 'javascript',
      'ts': 'typescript',
      'tsx': 'typescript',
      'py': 'python',
      'java': 'java',
      'cpp': 'cpp',
      'c': 'c',
      'h': 'c',
      'cs': 'csharp',
      'go': 'go',
      'rb': 'ruby',
      'php': 'php',
      'swift': 'swift',
      'kt': 'kotlin',
      'rs': 'rust',
      'html': 'html',
      'css': 'css',
      'scss': 'scss',
      'json': 'json',
      'xml': 'xml',
      'yaml': 'yaml',
      'yml': 'yaml',
      'md': 'markdown',
      'txt': 'text'
    };
    return languageMap[extension] || extension;
  }

  isCodeFile(fileName) {
    const nonCodeExtensions = ['md', 'txt', 'json', 'yaml', 'yml', 'lock', 'gitignore'];
    const extension = fileName.split('.').pop().toLowerCase();
    return !nonCodeExtensions.includes(extension);
  }

  destroy() {
    if (this.observer) {
      this.observer.disconnect();
    }
    chrome.runtime.onMessage.removeListener(this.handleMessage);
  }
}

if (!window.contentApp) {

  window.contentApp = new ContentApp();

} else {

}