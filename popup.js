// ============================================
// 🔒 SECURITY UTILITIES
// ============================================

/**
 * Sanitizes user input to prevent XSS attacks
 * @param {string} input - User input to sanitize
 * @returns {string} - Sanitized string
 */
function sanitizeInput(input) {
  if (typeof input !== 'string') return '';
  
  const div = document.createElement('div');
  div.textContent = input;
  return div.innerHTML;
}

/**
 * Validates and sanitizes storage data
 * @param {any} data - Data to validate
 * @returns {boolean} - True if data is safe
 */
function validateStorageData(data) {
  if (data === null || data === undefined) return true;
  
  // Prevent storing functions or complex objects
  const type = typeof data;
  if (type === 'function' || type === 'object' && !Array.isArray(data) && data.constructor !== Object) {
    console.warn('⚠️ Invalid storage data type detected');
    return false;
  }
  
  // Check for circular references in objects
  try {
    JSON.stringify(data);
  } catch (e) {
    console.warn('⚠️ Circular reference detected in storage data');
    return false;
  }
  
  return true;
}

/**
 * Rate limiter to prevent excessive API calls
 */
class RateLimiter {
  constructor(maxCalls = 10, timeWindow = 60000) {
    this.maxCalls = maxCalls;
    this.timeWindow = timeWindow;
    this.calls = [];
  }

  canProceed() {
    const now = Date.now();
    this.calls = this.calls.filter(time => now - time < this.timeWindow);
    
    if (this.calls.length >= this.maxCalls) {
      return false;
    }
    
    this.calls.push(now);
    return true;
  }
}

const storageRateLimiter = new RateLimiter(50, 60000); // 50 calls per minute (increased)

/**
 * Secure storage wrapper with validation and rate limiting
 * Critical operations bypass rate limiting
 */
const secureStorage = {
  async get(keys, critical = false) {
    if (!critical && !storageRateLimiter.canProceed()) {
      console.warn('⚠️ Storage access rate limit exceeded');
      return {};
    }
    
    try {
      return await new Promise((resolve) => {
        chrome.storage.local.get(keys, (result) => {
          if (chrome.runtime.lastError) {
            console.error('Storage error:', chrome.runtime.lastError);
            resolve({});
            return;
          }
          resolve(result || {});
        });
      });
    } catch (error) {
      console.error('Storage get error:', error);
      return {};
    }
  },

  async set(data, critical = false) {
    if (!critical && !storageRateLimiter.canProceed()) {
      console.warn('⚠️ Storage access rate limit exceeded');
      return false;
    }
    
    if (!validateStorageData(data)) {
      console.warn('⚠️ Invalid data rejected');
      return false;
    }
    
    try {
      return await new Promise((resolve) => {
        chrome.storage.local.set(data, () => {
          if (chrome.runtime.lastError) {
            console.error('Storage error:', chrome.runtime.lastError);
            resolve(false);
            return;
          }
          resolve(true);
        });
      });
    } catch (error) {
      console.error('Storage set error:', error);
      return false;
    }
  }
};

// ============================================
// 🎨 UI INITIALIZATION
// ============================================

document.addEventListener("DOMContentLoaded", async () => {
  // Initialize UI elements
  const toggle = document.getElementById("toggleDetect");
  const statusText = document.getElementById("statusText");
  const statusDot = document.getElementById("statusDot");
  const statusCard = document.getElementById("statusCard");
  const securityStatus = document.getElementById("securityStatus");
  const securityValue = document.getElementById("securityValue");
  const tamperStatus = document.getElementById("tamperStatus");
  const detectedCount = document.getElementById("detectedCount");
  const autoBlur = document.getElementById("autoBlur");
  const showWarnings = document.getElementById("showWarnings");

  // ============================================
  // 🔒 SECURITY CHECK
  // ============================================
  async function checkSecurityStatus() {
    try {
      const result = await secureStorage.get(['tamperDetected', 'cyberbullyEnabled']);
      const tampered = result.tamperDetected === true;
      const isEnabled = result.cyberbullyEnabled !== false; // Default true
      
      if (tampered) {
        securityStatus.className = 'security-status danger';
        securityValue.textContent = 'Compromised';
        tamperStatus.textContent = 'Tampered';
        tamperStatus.className = 'status-indicator-text danger';
        
        // Disable toggle if tampered
        if (toggle) {
          toggle.disabled = true;
          toggle.checked = false;
        }
        
        // Show warning
        statusText.textContent = 'Security Issue Detected';
        statusCard.classList.remove('active');
        statusDot.classList.remove('active');
      } else {
        // Check if detection is enabled or disabled
        if (!isEnabled) {
          securityStatus.className = 'security-status warning';
          securityValue.textContent = 'Unprotected';
          tamperStatus.textContent = 'Detection Off';
          tamperStatus.className = 'status-indicator-text warning';
        } else {
          securityStatus.className = 'security-status';
          securityValue.textContent = 'Protected';
          tamperStatus.textContent = 'Secure';
          tamperStatus.className = 'status-indicator-text';
        }
        
        if (toggle) {
          toggle.disabled = false;
        }
      }
    } catch (error) {
      console.error('Security check error:', error);
      securityStatus.className = 'security-status warning';
      securityValue.textContent = 'Unknown';
    }
  }

  // ============================================
  // 📊 STATS LOADING
  // ============================================
  async function loadStats() {
    try {
      const result = await secureStorage.get(['detectedCount', 'lastResetDate']);
      
      // Check if stats need to be reset (new day)
      const today = new Date().toDateString();
      const lastResetDate = result.lastResetDate || today;
      
      // Only reset if it's actually a new day (not just missing date)
      if (lastResetDate !== today && result.lastResetDate !== undefined) {
        // Stats will be reset by content script, just show 0 for now
        detectedCount.textContent = '0';
        return;
      }
      
      // Sanitize and display stats
      const detected = parseInt(result.detectedCount || 0, 10);
      
      detectedCount.textContent = sanitizeInput(String(isNaN(detected) ? 0 : detected));
    } catch (error) {
      console.error('Stats loading error:', error);
      detectedCount.textContent = '0';
    }
  }

  // ============================================
  // ⚙️ SETTINGS LOADING
  // ============================================
  async function loadSettings() {
    try {
      const result = await secureStorage.get(['autoBlur', 'showWarnings']);
      
      if (autoBlur) {
        autoBlur.checked = result.autoBlur !== false; // Default to true
      }
      
      if (showWarnings) {
        showWarnings.checked = result.showWarnings !== false; // Default to true
      }
    } catch (error) {
      console.error('Settings loading error:', error);
    }
  }

  // ============================================
  // 🔄 TOGGLE HANDLING
  // ============================================
  async function initializeToggle() {
    try {
      const result = await secureStorage.get(['cyberbullyEnabled'], true); // Critical read
      // Default to enabled if not set (first time use)
      const isEnabled = result.cyberbullyEnabled !== false;
      
      if (toggle) {
        toggle.checked = isEnabled;
        updateStatusUI(isEnabled);
        
        // If it's the first time (not explicitly set), enable it
        if (result.cyberbullyEnabled === undefined) {
          await secureStorage.set({ cyberbullyEnabled: true }, true); // Critical write
        }
      }
    } catch (error) {
      console.error('Toggle initialization error:', error);
    }
  }

  function updateStatusUI(enabled) {
    if (enabled) {
      statusText.textContent = 'Detection is ON';
      statusDot.classList.add('active');
      statusCard.classList.add('active');
    } else {
      statusText.textContent = 'Detection is OFF';
      statusDot.classList.remove('active');
      statusCard.classList.remove('active');
    }
  }

  // ============================================
  // 🎯 EVENT LISTENERS
  // ============================================
  
  // Toggle detection
  if (toggle) {
    let isToggling = false; // Prevent rapid toggling
    toggle.addEventListener("change", async () => {
      if (isToggling) {
        // Revert if already toggling
        toggle.checked = !toggle.checked;
        return;
      }
      
      isToggling = true;
      const enabled = toggle.checked;
      
      // Validate toggle state
      if (typeof enabled !== 'boolean') {
        console.warn('⚠️ Invalid toggle state');
        toggle.checked = !enabled;
        isToggling = false;
        return;
      }
      
      updateStatusUI(enabled);
      
      // Save securely (critical operation - bypasses rate limiter)
      const success = await secureStorage.set({ cyberbullyEnabled: enabled }, true);
      if (!success) {
        console.error('Failed to save toggle state');
        toggle.checked = !enabled;
        updateStatusUI(!enabled);
        isToggling = false;
        return;
      }
      
      // Notify content script
      try {
        const tabs = await new Promise((resolve) => {
          chrome.tabs.query({ active: true, currentWindow: true }, resolve);
        });
        
        if (tabs && tabs[0]) {
          chrome.tabs.sendMessage(tabs[0].id, {
            action: enabled ? 'enable' : 'disable',
            timestamp: Date.now()
          }).catch(err => {
            // Content script might not be loaded, that's okay
            console.log('Content script not ready:', err.message);
          });
        }
      } catch (error) {
        console.error('Message sending error:', error);
      }
      
      isToggling = false;
    });
  }

  // Settings handlers
  if (autoBlur) {
    autoBlur.addEventListener('change', async () => {
      // Critical operation - bypasses rate limiter
      const success = await secureStorage.set({ 
        autoBlur: autoBlur.checked 
      }, true);
      if (!success) {
        autoBlur.checked = !autoBlur.checked;
        console.error('Failed to save autoBlur setting');
      } else {
        // Notify content script of setting change
        try {
          const tabs = await new Promise((resolve) => {
            chrome.tabs.query({ active: true, currentWindow: true }, resolve);
          });
          if (tabs && tabs[0]) {
            chrome.tabs.sendMessage(tabs[0].id, {
              action: 'settingsChanged',
              settings: { autoBlur: autoBlur.checked }
            }).catch(() => {}); // Ignore if content script not ready
          }
        } catch (error) {
          console.error('Failed to notify content script:', error);
        }
      }
    });
  }

  if (showWarnings) {
    showWarnings.addEventListener('change', async () => {
      // Critical operation - bypasses rate limiter
      const success = await secureStorage.set({ 
        showWarnings: showWarnings.checked 
      }, true);
      if (!success) {
        showWarnings.checked = !showWarnings.checked;
        console.error('Failed to save showWarnings setting');
      } else {
        // Notify content script of setting change
        try {
          const tabs = await new Promise((resolve) => {
            chrome.tabs.query({ active: true, currentWindow: true }, resolve);
          });
          if (tabs && tabs[0]) {
            chrome.tabs.sendMessage(tabs[0].id, {
              action: 'settingsChanged',
              settings: { showWarnings: showWarnings.checked }
            }).catch(() => {}); // Ignore if content script not ready
          }
        } catch (error) {
          console.error('Failed to notify content script:', error);
        }
      }
    });
  }

  // ============================================
  // 🔄 STORAGE CHANGE LISTENER
  // ============================================
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local') {
      // Update stats if changed
      if (changes.detectedCount) {
        loadStats();
      }
      
      // Update toggle if changed externally
      if (changes.cyberbullyEnabled && toggle) {
        const enabled = changes.cyberbullyEnabled.newValue === true;
        toggle.checked = enabled;
        updateStatusUI(enabled);
        // Update security status when toggle changes
        checkSecurityStatus();
      }
      
      // Update security status
      if (changes.tamperDetected) {
        checkSecurityStatus();
      }
    }
  });

  // ============================================
  // 🚀 INITIALIZATION
  // ============================================
  await Promise.all([
    checkSecurityStatus(),
    loadStats(),
    loadSettings(),
    initializeToggle()
  ]);

  // Refresh stats periodically
  setInterval(loadStats, 5000);
  
  // Re-check security status periodically
  setInterval(checkSecurityStatus, 10000);
});

// ============================================
// 🛡️ ERROR HANDLING
// ============================================
window.addEventListener('error', (event) => {
  console.error('Popup error:', event.error);
  // Prevent error from breaking the UI
  event.preventDefault();
});

// Handle unhandled promise rejections
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled promise rejection:', event.reason);
  event.preventDefault();
});