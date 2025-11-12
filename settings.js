//apikey fetch needs logic change, this is for testing purpose only
document.addEventListener('DOMContentLoaded', async function () {
  const result = await chrome.storage.local.get(['huggingfaceApiKey']);
  if (result.huggingfaceApiKey) {
    document.getElementById('api-key').value = result.huggingfaceApiKey;
  }

  document.getElementById('save-btn').addEventListener('click', saveApiKey);
  document.getElementById('validate-btn').addEventListener('click', validateApiKey);
});

async function saveApiKey() {
  const apiKey = document.getElementById('api-key').value.trim();

  if (!apiKey) {
    showStatus('Please enter an API key', 'error');
    return;
  }

  try {
    await chrome.storage.local.set({ huggingfaceApiKey: apiKey });
    showStatus('API key saved successfully!', 'success');
  } catch (error) {
    showStatus('Failed to save API key: ' + error.message, 'error');
  }
}

async function validateApiKey() {
  const apiKey = document.getElementById('api-key').value.trim();

  if (!apiKey) {
    showStatus('Please enter an API key first', 'error');
    return;
  }

  showStatus('Validating API key...', 'info');

  try {
    // Test the API key by making a simple request via the background script
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: "huggingfaceApiRequest",
        apiKey: apiKey,
        // Use a simple, fast model for validation
        model: "HuggingFaceH4/zephyr-7b-beta",
        prompt: "Hello, world! Say hi back."
      }, resolve);
    });

    if (response.success) {
      showStatus('✅ API key is valid! Model responded successfully.', 'success');
    } else {
      showStatus('❌ API key validation failed: ' + response.error, 'error');
    }
  } catch (error) {
    showStatus('❌ Validation failed: ' + error.message, 'error');
  }
}

function showStatus(message, type) {
  const statusEl = document.getElementById('status');
  statusEl.textContent = message;
  statusEl.className = `status ${type}`;
}