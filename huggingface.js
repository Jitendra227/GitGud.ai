class HuggingFaceService {
  constructor() {
    this.apiKey = null;
    this.defaultModel = 'mistralai/Mistral-7B-Instruct-v0.2'; // A good default for code analysis
    // Note: API calls are made via background.js, not directly from here
    this.initialize();
  }

  async initialize() {
    await this.loadApiKey();
  }

  async loadApiKey() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['huggingfaceApiKey'], (result) => {
        this.apiKey = result.huggingfaceApiKey;
        
        resolve();
      });
    });
  }

  async saveApiKey(apiKey) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ huggingfaceApiKey: apiKey }, () => {
        this.apiKey = apiKey;
        resolve();
      });
    });
  }

  async analyzeCodeWithAI(codeData) {
    if (!this.apiKey) {
      // Ensure this error is thrown and caught by background.js
      throw new Error('HuggingFace API key not configured. Please set it in the extension settings.');
    }

    const prompt = this.createAnalysisPrompt(codeData);

    //most of these dont work, will update in future
    const modelsToTry = [
      "Qwen/Qwen2.5-Coder-32B-Instruct:nscale",
      "deepseek-ai/DeepSeek-OCR",
      "deepseek-ai/DeepSeek-V2.5",
      "deepseek-ai/DeepSeek-Coder-V2-Lite-Instruct",
      "mistralai/Mistral-7B-Instruct-v0.2",
      "mistralai/Mistral-7B-Instruct-v0.1",
      "HuggingFaceH4/zephyr-7b-beta",
      "meta-llama/Llama-3.1-8B-Instruct",
      "google/gemma-2-9b-it"
    ];

    try {
      // 1. Send the API request via the background script (to avoid CORS)
      const analysis = await this.queryHuggingFaceWithRetry(prompt, modelsToTry);

      // 2. Parse the (successful) response
      return this.parseAIResponseSafely(analysis, codeData);

    } catch (error) {
      throw new Error(`AI analysis failed: ${error.message}`);
    }
  }

  // Query HuggingFace API with retry logic across multiple models
  async queryHuggingFaceWithRetry(prompt, models = [this.defaultModel]) {
    const API_TIMEOUT = 30000;
    
    // Try each model in sequence
    for (const model of models) {
      try {
        
        
        // Use the existing queryHuggingFace method which delegates to background script
        // Add timeout wrapper
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error(`Request timed out after ${API_TIMEOUT / 1000} seconds`)), API_TIMEOUT);
        });
        
        const result = await Promise.race([
          this.queryHuggingFace(prompt, model, 1), // Single attempt per model
          timeoutPromise
        ]);
        
        return result; // Success - return the result
        
      } catch (error) {
        console.warn(`Model ${model} failed:`, error.message);
        // Continue to next model
        if (model === models[models.length - 1]) {
          // Last model failed, throw the error
          throw new Error(`All models failed. Last error: ${error.message}`);
        }
        // Wait a bit before trying next model
        await this.delay(1000);
      }
    }
    
    throw new Error('All model attempts failed');
  }

  async queryHuggingFace(prompt, model, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const response = await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage({
            action: "huggingfaceApiRequest",
            apiKey: this.apiKey,
            model: model,
            prompt: prompt
          }, (response) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else {
              resolve(response);
            }
          });
        });

        if (response.success) {
          return response.data;
        } else if (response.error && response.error.includes("Model is loading")) {
          await this.delay(5000);
          continue;
        } else {
          throw new Error(response.error); // Throw other API errors
        }

      } catch (error) {
        if (attempt === retries) throw error;
        await this.delay(2000 * attempt);
      }
    }
    // If all retries fail, throw the error
    throw new Error('HuggingFace API request failed after multiple retries.');
  }

  createAnalysisPrompt(codeData) {
    // Build file context with line numbers
    let fileContext = '';
    codeData.files.forEach((file, idx) => {
      const lineData = file.lineData || [];
      fileContext += `\n\nFile ${idx + 1}: ${file.name} (${file.language})\n`;
      fileContext += `Lines changed: +${file.added} -${file.deleted}\n`;
      
      if (lineData.length > 0) {
        fileContext += 'Code changes:\n';
        lineData.slice(0, 50).forEach((lineInfo, lineIdx) => {
          const lineNum = lineInfo.lineNumber ? `Line ${lineInfo.lineNumber}` : `Line ${lineIdx + 1}`;
          const marker = lineInfo.isAddition ? '+' : lineInfo.isDeletion ? '-' : ' ';
          fileContext += `${marker} ${lineNum}: ${lineInfo.text.substring(0, 150)}\n`;
        });
        if (lineData.length > 50) {
          fileContext += `... (${lineData.length - 50} more lines)\n`;
        }
      }
    });

    // This prompt is critical for getting a good JSON response
    return `You are an expert code reviewer analyzing a GitHub Pull Request. Provide actionable, line-specific feedback.

CONTEXT:
- Files changed: ${codeData.files.length}
- Total changes: ${codeData.totalChanges} lines
- File types: ${[...new Set(codeData.files.map(f => f.language))].join(', ')}

CODE CHANGES:
${fileContext}

ANALYSIS REQUIREMENTS:
1. Security vulnerabilities (CRITICAL) - SQL injection, XSS, code injection, insecure dependencies
2. Performance issues (HIGH) - N+1 queries, inefficient algorithms, memory leaks
3. Code quality (MEDIUM/LOW) - Code smells, maintainability, best practices
4. Bugs (CRITICAL/HIGH) - Logic errors, edge cases, potential runtime errors

IMPORTANT: For each suggestion, try to identify the specific file and approximate line number if possible. Reference the line numbers from the code changes above.

Respond ONLY with valid JSON in this exact format:
{
  "summary": "Brief overall summary (2-3 sentences) highlighting critical issues and overall code quality.",
  "suggestions": [
    {
      "title": "Short, descriptive title (max 60 chars)",
      "description": "Detailed explanation with specific file/line reference when possible. Include concrete fix suggestions.",
      "severity": "CRITICAL|HIGH|MEDIUM|LOW",
      "category": "security|performance|maintainability|best-practices|bug",
      "file": "filename.ext",
      "lineNumber": 42,
      "lineContent": "code snippet from that line"
    }
  ],
  "metrics": {
    "criticalIssues": 0,
    "improvements": 0,
    "positiveFindings": 0
  }
}

Return ONLY the JSON object, no markdown, no explanations outside the JSON.`;
  }

  parseAIResponseSafely(aiResponse, codeData) {
    try {

      let jsonString = '';
      
      if (typeof aiResponse === 'string') {
        // Try to find JSON block, handling markdown code blocks
        const jsonMatch = aiResponse.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) || 
                         aiResponse.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          jsonString = jsonMatch[1] || jsonMatch[0];
        } else {
          throw new Error("AI response did not contain a valid JSON block.");
        }
      } else {
        throw new Error("AI response is not a string.");
      }

      // Parse JSON
      const parsedJson = JSON.parse(jsonString);

      // Basic validation
      if (!parsedJson.summary || !Array.isArray(parsedJson.suggestions)) {
        throw new Error("AI response JSON is missing required fields (summary or suggestions array).");
      }

      parsedJson.suggestions = parsedJson.suggestions.map(s => ({
        ...s,
        type: s.severity === 'CRITICAL' || s.severity === 'HIGH' ? 'critical' : 'improvement',
        severity: s.severity || 'MEDIUM',
        category: s.category || 'best-practices',
        file: s.file || 'Unknown',
        lineNumber: s.lineNumber || null,
        lineContent: s.lineContent || null,
        priority: s.severity === 'CRITICAL' ? 1 : s.severity === 'HIGH' ? 2 : s.severity === 'MEDIUM' ? 3 : 4
      }));

      // Calculate metrics if not provided
      if (!parsedJson.metrics) {
        parsedJson.metrics = {
          criticalIssues: parsedJson.suggestions.filter(s => s.severity === 'CRITICAL').length,
          improvements: parsedJson.suggestions.filter(s => s.severity === 'MEDIUM' || s.severity === 'LOW').length,
          positiveFindings: parsedJson.suggestions.filter(s => s.severity === 'POSITIVE').length
        };
      }

      return parsedJson;

    } catch (error) {
      console.error('Failed to parse AI JSON response:', error);
      console.error('Response was:', aiResponse?.substring(0, 500));
      throw new Error(`AI analysis failed to produce a valid response format: ${error.message}`);
    }
  }

  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

window.huggingFaceService = new HuggingFaceService();