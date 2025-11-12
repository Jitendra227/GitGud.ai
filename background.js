// background.js - FIXED AND SIMPLIFIED VERSION

class ExtensionBackground {
  constructor() {
    
    this.connectedTabs = new Set();
    this.initializeEventListeners();
    
  }

  initializeEventListeners() {
    

    chrome.runtime.onInstalled.addListener((details) => {
      
      this.handleInstall(details);
    });

    chrome.action.onClicked.addListener((tab) => {
      
      this.handleActionClick(tab);
    });

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      
      return this.handleMessage(request, sender, sendResponse);
    });

    chrome.tabs.onRemoved.addListener((tabId) => {
      this.handleTabRemoved(tabId);
    });

    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      this.handleTabUpdated(tabId, changeInfo, tab);
    });

    
  }

  handleInstall(details) {
    if (details.reason === 'install') {
      chrome.storage.local.set({
        'settings': {
          'autoReview': false,
          'showSuggestions': true,
          'theme': 'dark',
          'enableSecurityScan': true,
          'enablePerformanceCheck': true,
          'enableBestPractices': true,
          'maxSuggestions': 50
        },
        'usageStats': {
          'reviewsCompleted': 0,
          'lastReview': null,
          'totalFilesAnalyzed': 0,
          'totalSuggestionsFound': 0
        }
      });
    }
  }

  async handleActionClick(tab) {
    const tabId = tab.id;
    try {
      await this.openSidePanel(tabId);
    } catch (error) {
      console.error('Failed to handle action click:', error);
    }
  }

  async openSidePanel(tabId) {
    if (!tabId) {
      console.error('Cannot open side panel: No valid tab ID provided.');
      return;
    }

    

    try {
      await chrome.sidePanel.open({ tabId: tabId });
      
    } catch (e) {
      console.error('Failed to open side panel:', e);
      try {
        await chrome.sidePanel.setOptions({
          tabId: tabId,
          path: 'sidepanel.html',
          enabled: true
        });
      } catch (e2) {
        console.error('Failed to set side panel options:', e2);
      }
    }
  }

  handleMessage(request, sender, sendResponse) {
    

    if (request.action === "startReview") {
      

      // Handle async operation
      this.startReviewFlow(request.tabId)
        .then(result => {
          
          sendResponse(result);
        })
        .catch(error => {
          console.error('❌ Review flow error:', error);
          sendResponse({ success: false, error: error.message });
        });

      return true; // Keep channel open for async response
    }

    if (request.action === "huggingfaceApiRequest") {
      

      this.huggingfaceApiRequest(request)
        .then(result => sendResponse(result))
        .catch(error => sendResponse({ success: false, error: error.message }));

      return true;
    }

    if (request.action === "reviewCompleted") {
      

      this.updateUsageStats(request.data)
        .then(() => sendResponse({ success: true }))
        .catch(error => sendResponse({ success: false, error: error.message }));

      return true;
    }

    
    return false;
  }

  async startReviewFlow(tabId) {
    

    try {
      // Step 1: Get code data from content script
      
      const codeDataResponse = await this.sendMessageToTab(tabId, { action: "getCodeData" });

      

      if (!codeDataResponse || !codeDataResponse.success) {
        throw new Error(codeDataResponse?.error || 'Failed to get code data from page');
      }

      const codeData = codeDataResponse.codeData;
      
      console.log('✅ Code data received:', {
        filesCount: codeData?.files?.length,
        totalChanges: codeData?.totalChanges,
        hasFiles: Array.isArray(codeData?.files)
      });

      // Validate codeData structure
      if (!codeData || !Array.isArray(codeData.files)) {
        console.error('❌ Invalid code data structure:', codeData);
        throw new Error('Invalid code data: files array is missing or malformed');
      }

      // Step 2: Run analysis (try AI first, fallback to rule-based)
      
      let analysis;
      
      // Always use fallback for now (AI can be enabled later)
      // This ensures suggestions are always shown
      
      analysis = this.fallbackAnalysis(codeData);
      
      
      // Optional: Try AI analysis in the background (commented out for reliability)
      
      try {
        // Try AI analysis via content script
        
        const aiAnalysisResponse = await this.sendMessageToTab(tabId, { 
          action: "analyzeWithAI", 
          codeData: codeData 
        });
        
        if (aiAnalysisResponse && aiAnalysisResponse.success && aiAnalysisResponse.analysis) {
          analysis = aiAnalysisResponse.analysis;
          
        } else {
          throw new Error('AI analysis not available or failed');
        }
      } catch (error) {
        console.warn('⚠️ AI analysis failed, using fallback:', error.message);
        // Use fallback analysis
        analysis = this.fallbackAnalysis(codeData);
        
      }
      

      // Step 3: Format review data
      
      const reviewData = this.formatReviewData(analysis, codeData);
      

      // Step 4: Update stats
      
      await this.updateUsageStats(reviewData);
      

      return {
        success: true,
        reviewData: reviewData
      };

    } catch (error) {
      console.error('💥 Review flow failed:', error);
      throw error;
    }
  }

  async sendMessageToTab(tabId, message) {
    

    // First, ensure content script is injected
    try {
      await this.ensureContentScriptInjected(tabId);
    } catch (error) {
      console.warn('⚠️ Could not inject content script:', error);
      // Continue anyway, might already be injected
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        console.error('⏰ Content script timeout after 15 seconds');
        reject(new Error("Content script response timed out"));
      }, 15000);

      // Retry logic for connection issues
      const attemptSend = (retries = 3) => {
        chrome.tabs.sendMessage(tabId, message, (response) => {
          if (chrome.runtime.lastError) {
            clearTimeout(timeout);
            if (retries > 0 && chrome.runtime.lastError.message.includes('Receiving end does not exist')) {
              setTimeout(() => attemptSend(retries - 1), 500);
            } else {
              console.error('❌ Message error:', chrome.runtime.lastError.message);
              reject(new Error(chrome.runtime.lastError.message));
            }
          } else {
            clearTimeout(timeout);
            
            resolve(response);
          }
        });
      };

      attemptSend();
    });
  }

  async ensureContentScriptInjected(tabId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.url || !tab.url.includes('github.com')) {
        throw new Error('Not a GitHub page');
      }

      // Check if content script is already injected by trying to send a ping
      return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, { action: 'ping' }, (response) => {
          if (chrome.runtime.lastError) {
            // Content script not loaded, inject it
            
            chrome.scripting.executeScript({
              target: { tabId: tabId },
              files: ['huggingface.js', 'content.js']
            }).then(() => {
              
              // Wait a bit for scripts to initialize
              setTimeout(() => resolve(), 500);
            }).catch((error) => {
              console.error('❌ Failed to inject scripts:', error);
              reject(error);
            });
          } else {
            // Already loaded
            resolve();
          }
        });
      });
    } catch (error) {
      console.error('❌ Error ensuring content script:', error);
      throw error;
    }
  }

  fallbackAnalysis(codeData) {
    

    const files = codeData.files || [];
    const suggestions = this.generateFileSpecificSuggestions(files);

    return {
      summary: this.generateSummary(files, suggestions),
      suggestions,
      metrics: this.calculateMetrics(files, suggestions),
      timeEstimate: this.calculateTimeEstimate(suggestions, files),
      qualityScore: this.calculateQualityScore(suggestions, files),
      riskAssessment: this.assessRiskLevel(suggestions)
    };
  }

  generateFileSpecificSuggestions(files) {
    const suggestions = [];

    files.forEach(file => {
      const lineData = file.lineData || [];
      
      // JavaScript/TypeScript checks with line numbers
      if (file.language === 'javascript' || file.language === 'typescript' || 
          file.language === 'js' || file.language === 'ts' || 
          file.name.endsWith('.js') || file.name.endsWith('.ts') || 
          file.name.endsWith('.jsx') || file.name.endsWith('.tsx')) {
        
        // Check for eval() with line numbers
        lineData.forEach((lineInfo, idx) => {
          if (lineInfo.text.includes('eval(')) {
            suggestions.push({
              title: `Security: Use of 'eval()' in ${file.name}`,
              description: `The use of 'eval()' is dangerous and can lead to code injection vulnerabilities. Consider using safe alternatives like JSON.parse() for JSON data or Function() constructor with proper validation.`,
              severity: 'CRITICAL',
              type: 'critical',
              category: 'security',
              file: file.name,
              lineNumber: lineInfo.lineNumber || idx + 1,
              lineContent: lineInfo.text.substring(0, 100),
              priority: 1
            });
          }
        });

        // Check for console.log with line numbers
        // lineData.forEach((lineInfo, idx) => {
        //   if (lineInfo.isAddition && lineInfo.text.includes(') {
        //     suggestions.push({
        //       title: `Best Practice: Remove console.log in ${file.name}`,
        //       description: `Debug statements should be removed before merging. Use proper logging libraries in production.`,
        //       severity: 'LOW',
        //       type: 'improvement',
        //       category: 'best-practices',
        //       file: file.name,
        //       lineNumber: lineInfo.lineNumber || idx + 1,
        //       lineContent: lineInfo.text.substring(0, 100),
        //       priority: 3
        //     });
        //   }
        // });

        // Check for var usage with line numbers
        lineData.forEach((lineInfo, idx) => {
          if (lineInfo.isAddition && lineInfo.text.match(/\bvar\s+/)) {
            suggestions.push({
              title: `Modernize: Use 'let' or 'const' instead of 'var' in ${file.name}`,
              description: `Modern JavaScript uses 'let' and 'const' for better scoping. 'var' has function scope which can lead to bugs.`,
              severity: 'LOW',
              type: 'improvement',
              category: 'best-practices',
              file: file.name,
              lineNumber: lineInfo.lineNumber || idx + 1,
              lineContent: lineInfo.text.substring(0, 100),
              priority: 3
            });
          }
        });

        // Check for == instead of ===
        lineData.forEach((lineInfo, idx) => {
          if (lineInfo.isAddition && lineInfo.text.match(/[^=!]==[^=]/)) {
            suggestions.push({
              title: `Best Practice: Use strict equality (===) in ${file.name}`,
              description: `Use '===' instead of '==' to avoid type coercion issues.`,
              severity: 'MEDIUM',
              type: 'improvement',
              category: 'best-practices',
              file: file.name,
              lineNumber: lineInfo.lineNumber || idx + 1,
              lineContent: lineInfo.text.substring(0, 100),
              priority: 2
            });
          }
        });

        // Check for potential security issues
        lineData.forEach((lineInfo, idx) => {
          if (lineInfo.text.includes('innerHTML') && !lineInfo.text.includes('DOMPurify')) {
            suggestions.push({
              title: `Security: Potential XSS vulnerability with innerHTML in ${file.name}`,
              description: `Using innerHTML with user input can lead to XSS attacks. Consider using textContent or sanitize with DOMPurify.`,
              severity: 'HIGH',
              type: 'critical',
              category: 'security',
              file: file.name,
              lineNumber: lineInfo.lineNumber || idx + 1,
              lineContent: lineInfo.text.substring(0, 100),
              priority: 1
            });
          }
        });
      }

      // Python checks
      if (file.language === 'python' || file.name.endsWith('.py')) {
        lineData.forEach((lineInfo, idx) => {
          if (lineInfo.text.includes('eval(') || lineInfo.text.includes('exec(')) {
            suggestions.push({
              title: `Security: Use of eval() or exec() in ${file.name}`,
              description: `Using eval() or exec() with user input is dangerous. Consider safer alternatives.`,
              severity: 'CRITICAL',
              type: 'critical',
              category: 'security',
              file: file.name,
              lineNumber: lineInfo.lineNumber || idx + 1,
              lineContent: lineInfo.text.substring(0, 100),
              priority: 1
            });
          }
        });
      }

      // General checks for all files
      if (file.changes > 100) {
        suggestions.push({
          title: `Large Change: ${file.name} has ${file.changes} changes`,
          description: `Consider breaking this into smaller, focused changes for easier review. Large PRs are harder to review and more error-prone.`,
          severity: 'MEDIUM',
          type: 'improvement',
          category: 'maintainability',
          file: file.name,
          priority: 2
        });
      }

      // Check for TODO/FIXME comments in line data
      if (lineData && lineData.length > 0) {
        lineData.forEach((lineInfo, idx) => {
          if (lineInfo.text && lineInfo.text.match(/TODO|FIXME|XXX|HACK/i)) {
            suggestions.push({
              title: `Code Quality: TODO/FIXME comment found in ${file.name}`,
              description: `Consider addressing or documenting this TODO/FIXME before merging.`,
              severity: 'LOW',
              type: 'improvement',
              category: 'maintainability',
              file: file.name,
              lineNumber: lineInfo.lineNumber || idx + 1,
              lineContent: lineInfo.text.substring(0, 100),
              priority: 3
            });
          }
        });
      }

      // Check for TODO/FIXME in raw lines if lineData is not available
      if ((!lineData || lineData.length === 0) && file.lines && file.lines.length > 0) {
        file.lines.forEach((line, idx) => {
          if (line && line.match(/TODO|FIXME|XXX|HACK/i)) {
            suggestions.push({
              title: `Code Quality: TODO/FIXME comment found in ${file.name}`,
              description: `Consider addressing or documenting this TODO/FIXME before merging.`,
              severity: 'LOW',
              type: 'improvement',
              category: 'maintainability',
              file: file.name,
              lineNumber: idx + 1,
              lineContent: line.substring(0, 100),
              priority: 3
            });
          }
        });
      }
    });

    // If no suggestions found, add a general review note
    if (suggestions.length === 0 && files.length > 0) {
      suggestions.push({
        title: `Code Review: ${files.length} file(s) analyzed`,
        description: `Reviewed ${files.length} file(s) with ${files.reduce((sum, f) => sum + (f.changes || 0), 0)} total changes. No specific issues detected. Consider reviewing for logic correctness, edge cases, and test coverage.`,
        severity: 'LOW',
        type: 'improvement',
        category: 'best-practices',
        file: 'General',
        priority: 4
      });
    }

    return suggestions.slice(0, 50);
  }

  generateSummary(files, suggestions) {
    const criticalCount = suggestions.filter(s => s.severity === 'CRITICAL').length;
    const highCount = suggestions.filter(s => s.severity === 'HIGH').length;

    let summary = `## 🤖 Code Review Summary\n\n`;
    summary += `Analyzed **${files.length} files** with **${suggestions.length} suggestions**.\n\n`;

    if (criticalCount > 0) {
      summary += `⚠️ **${criticalCount} CRITICAL issues** found - address immediately!\n\n`;
    } else {
      summary += `✅ No critical issues found.\n\n`;
    }

    if (highCount > 0) {
      summary += `🚨 ${highCount} high severity issues detected.\n\n`;
    }

    return summary;
  }

  calculateMetrics(files, suggestions) {
    return {
      filesAnalyzed: files.length,
      totalLines: files.reduce((sum, file) => sum + (file.lines?.length || 0), 0),
      totalChanges: files.reduce((sum, file) => sum + (file.changes || 0), 0),
      suggestionsCount: suggestions.length,
      criticalIssues: suggestions.filter(s => s.severity === 'CRITICAL').length,
      improvements: suggestions.filter(s => s.severity === 'MEDIUM' || s.severity === 'LOW').length,
      positiveFindings: 0
    };
  }

  calculateTimeEstimate(suggestions, files) {
    const criticalCount = suggestions.filter(s => s.severity === 'CRITICAL').length;
    const highCount = suggestions.filter(s => s.severity === 'HIGH').length;

    let fixTime = files.length * 5;
    fixTime += criticalCount * 30;
    fixTime += highCount * 15;

    const reviewTime = Math.max(5, Math.ceil(fixTime * 0.3));

    return {
      reviewTime: `${reviewTime}-${reviewTime + 5} min`,
      fixTime: `${fixTime}-${fixTime + 10} min`,
      totalTime: `${reviewTime + fixTime}-${reviewTime + fixTime + 15} min`
    };
  }

  calculateQualityScore(suggestions, files) {
    let score = 100;
    const criticalCount = suggestions.filter(s => s.severity === 'CRITICAL').length;
    const improvementCount = suggestions.filter(s => s.severity === 'MEDIUM' || s.severity === 'LOW').length;

    score -= criticalCount * 15;
    score -= improvementCount * 3;

    return Math.max(0, Math.min(100, score));
  }

  assessRiskLevel(suggestions) {
    const criticalCount = suggestions.filter(s => s.severity === 'CRITICAL').length;
    const securityCount = suggestions.filter(s => s.category === 'security').length;

    if (criticalCount > 0 || securityCount > 0) return "high";
    if (suggestions.length > 10) return "medium";
    return "low";
  }

  formatReviewData(analysis, codeData) {
    const suggestions = analysis.suggestions || [];
    const files = codeData.files || [];
    
    // Ensure all required fields are calculated
    const metrics = analysis.metrics || this.calculateMetrics(files, suggestions);
    const qualityScore = analysis.qualityScore !== undefined 
      ? analysis.qualityScore 
      : this.calculateQualityScore(suggestions, files);
    const riskAssessment = analysis.riskAssessment || this.assessRiskLevel(suggestions);
    const timeEstimate = analysis.timeEstimate || this.calculateTimeEstimate(suggestions, files);
    
    return {
      files: codeData.files.map(file => ({
        ...file,
        preview: file.lines ? file.lines.slice(0, 3).join('\n').substring(0, 200) : 'No preview'
      })),
      suggestions: suggestions,
      summary: analysis.summary || this.generateSummary(files, suggestions),
      metrics: metrics,
      timeEstimate: timeEstimate,
      qualityScore: qualityScore,
      riskAssessment: riskAssessment,
      timestamp: new Date().toISOString(),
      prInfo: codeData.prInfo
    };
  }

  async huggingfaceApiRequest(request) {
    const model = request.model || 'mistralai/Mistral-7B-Instruct-v0.2';
    const apiKey = request.apiKey;
    
    if (!apiKey) {
      return { success: false, error: 'API key is required' };
    }

    // Use the HuggingFace router chat completions endpoint
    // This is the recommended endpoint for instruction-based models
    const API_URL = 'https://router.huggingface.co/v1/chat/completions';
    
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: model,
          messages: [
            {
              role: 'user',
              content: request.prompt
            }
          ],
          temperature: 0.7,
          max_tokens: 2000
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = `HTTP ${response.status}`;
        
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.error?.message || errorJson.error || errorMessage;
        } catch (e) {
          // If JSON parsing fails, use the raw text (truncated)
          errorMessage = errorText.substring(0, 200) || errorMessage;
        }
        
        // Handle specific status codes
        if (response.status === 503) {
          return { success: false, error: 'Model is loading. Please try again in a few seconds.' };
        }
        
        if (response.status === 401) {
          return { success: false, error: 'Invalid API key. Please check your HuggingFace API key in settings.' };
        }
        
        if (response.status === 404) {
          return { success: false, error: `Model "${model}" not found. Please try a different model.` };
        }
        
        return { success: false, error: errorMessage };
      }

      const result = await response.json();

      // Handle the response format: { choices: [{ message: { content: "..." } }] }
      if (result.choices && Array.isArray(result.choices) && result.choices.length > 0) {
        const message = result.choices[0].message;
        if (message && message.content) {
          return { success: true, data: message.content };
        }
      }
      
      // If response has an error field
      if (result.error) {
        return { success: false, error: result.error.message || result.error };
      }
      
      return { success: false, error: 'Unexpected response format from API' };
      
    } catch (error) {
      // Network errors, timeouts, etc.
      return { 
        success: false, 
        error: error.message || 'Failed to connect to HuggingFace API. Please check your internet connection.' 
      };
    }
  }

  handleTabRemoved(tabId) {
    this.connectedTabs.delete(tabId);
  }

  handleTabUpdated(tabId, changeInfo, tab) {
    if (changeInfo.status === 'complete' && tab.url?.includes('github.com')) {
      
    }
  }

  async updateUsageStats(reviewData) {
    try {
      const data = await chrome.storage.local.get('usageStats');
      const stats = data.usageStats || {
        reviewsCompleted: 0,
        totalFilesAnalyzed: 0,
        totalSuggestionsFound: 0
      };

      stats.reviewsCompleted = (stats.reviewsCompleted || 0) + 1;
      stats.lastReview = new Date().toISOString();

      if (reviewData) {
        stats.totalFilesAnalyzed = (stats.totalFilesAnalyzed || 0) + (reviewData.metrics?.filesAnalyzed || 0);
        stats.totalSuggestionsFound = (stats.totalSuggestionsFound || 0) + (reviewData.metrics?.suggestionsCount || 0);
      }

      await chrome.storage.local.set({ usageStats: stats });
    } catch (error) {
      console.error('Failed to update stats:', error);
    }
  }
}


const background = new ExtensionBackground();
