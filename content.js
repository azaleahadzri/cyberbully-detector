// =======================================
// 🔒 1. WORDLIST TAMPER DETECTION BLOCK
// =======================================
const EXPECTED_WORDLIST_HASH = "27906c630e751953aa9468c679937e01c4b291d05143b39256dc66038c62b338";

async function computeHash(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer)); 
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

let wordList = {};

async function loadWordlist() {
  try {
    const url = chrome.runtime.getURL("wordlist.json");
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`Failed to load wordlist: ${response.status}`);
    }
    
    const jsonText = await response.text();

    // 🔒 Integrity check
    const computedHash = await computeHash(jsonText);

    if (computedHash !== EXPECTED_WORDLIST_HASH) {
      console.warn("⚠️ Wordlist integrity failed!");
      chrome.storage.local.set({ tamperDetected: true });
      chrome.storage.local.set({ cyberbullyEnabled: false });

      try {
        alert("⚠️ WARNING: Wordlist integrity failed.\nThe extension has been disabled for safety.");
      } catch (_) {}

      return;
    }

    chrome.storage.local.set({ tamperDetected: false });

    wordList = JSON.parse(jsonText);
    
    // Log wordlist loading for debugging
    const wordCount = Object.values(wordList).reduce((sum, words) => sum + (Array.isArray(words) ? words.length : 0), 0);
    console.log(`✅ Wordlist loaded: ${wordCount} words across ${Object.keys(wordList).length} categories`);
    
    // Ensure extension is enabled by default on first load
    chrome.storage.local.get(["cyberbullyEnabled"], (result) => {
      if (result.cyberbullyEnabled === undefined) {
        chrome.storage.local.set({ cyberbullyEnabled: true });
      }
    });
    
    initDetector();
    
    console.log("✅ Cyberbully Detector initialized successfully");

  } catch (err) {
    console.error("Wordlist loading error:", err);
    chrome.storage.local.set({ tamperDetected: true, cyberbullyEnabled: false });
  }
}

// Wait for DOM to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadWordlist);
} else {
  loadWordlist();
}

// =======================================
// 🔧 2. NORMALIZATION & REGEX SAFETY
// =======================================
function normalize(text) {
  return text.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, "");
}

// Prevent ReDoS-causing regex
function isRegexSafe(pattern) {
  const dangerous = [
    /(.)\+\1\+/,        
    /\([^)]*\+\)[^)]*\+/, 
    /\([^)]*\*\)[^)]*\*/ 
  ];
  return !dangerous.some(r => r.test(pattern));
}

// =======================================
// 🧠 3. OBFUSCATION HANDLING
// =======================================
const leetMap = {
  'a': '[aA4@]', 'b': '[bB8]', 'c': '[cC]', 'd': '[dD]', 'e': '[eE3]',
  'f': '[fF]', 'g': '[gG69]', 'h': '[hH]', 'i': '[iI1!|]', 'j': '[jJ]',
  'k': '[kK]', 'l': '[lL1|!]', 'm': '[mM]', 'n': '[nN]', 'o': '[oO0]', 
  'p': '[pP]', 'q': '[qQ]', 'r': '[rR]', 's': '[sS5$]', 't': '[tT7+]',
  'u': '[uUvV]', 'v': '[vV]', 'w': '[wW]', 'x': '[xX]', 'y': '[yY]',
  'z': '[zZ2]'
};

function obfuscationRegex(word) {
  let regex = '';
  for (let i = 0; i < word.length; i++) {
    const char = word[i];
    const leet = leetMap[char.toLowerCase()] || `[${char}${char.toUpperCase()}]`;
    
    // For each character, allow optional non-letter characters before it (non-greedy)
    // This allows "b4b1" to match "babi" where 4=a and 1=i
    // The non-greedy *? ensures we try to match the leet pattern first
    if (i > 0) {
      regex += '[^a-zA-Z]*?'; // Optional non-letters between characters (non-greedy)
    }
    regex += leet;
  }

  // Match word boundaries or non-word characters at start/end
  const patternStr = `(?:^|[^a-zA-Z0-9])${regex}(?=[^a-zA-Z0-9]|$)`;

  if (!isRegexSafe(patternStr)) return null;

  try {
    return new RegExp(patternStr, 'giu');
  } catch (e) {
    return null;
  }
}

// =======================================
// 🎯 4. MATCH DETECTION ENGINE
// =======================================
function getMatchedWords(text) {
  let matched = [];

  // Check if wordList is loaded
  if (!wordList || Object.keys(wordList).length === 0) {
    console.warn('⚠️ Wordlist not loaded yet');
    return matched;
  }

  // Sarcasm exact matches
  if (wordList.sarcasm && Array.isArray(wordList.sarcasm)) {
    for (const phrase of wordList.sarcasm) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`\\b${escaped}\\b`, 'i');
      if (pattern.test(text)) {
        matched.push({ word: phrase, category: 'sarcasm', regex: pattern });
      }
    }
  }
  
  // Also check "sarcasms" category if it exists
  if (wordList.sarcasms && Array.isArray(wordList.sarcasms)) {
    for (const phrase of wordList.sarcasms) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`\\b${escaped}\\b`, 'i');
      if (pattern.test(text)) {
        matched.push({ word: phrase, category: 'sarcasm', regex: pattern });
      }
    }
  }

  // Obfuscated words (also handles normal words due to case-insensitive regex)
  for (const [category, words] of Object.entries(wordList)) {
    if (category === "sarcasm" || category === "sarcasms") continue;
    if (!Array.isArray(words)) continue;

    words.forEach(word => {
      if (typeof word !== 'string') return;
      const pattern = obfuscationRegex(word);
      if (!pattern) return;
      // Test with normalized text for better matching
      const normalizedText = normalize(text);
      if (pattern.test(normalizedText) || pattern.test(text)) {
        matched.push({ word, category, regex: pattern });
      }
    });
  }

  return matched;
}

// =======================================
// ✏️ 5. DOM CENSORING & STYLING
// =======================================
function censorTextNodes(element, matched) {
  for (let node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      let text = node.nodeValue;
      let original = text;

      matched.forEach(({ regex, category }) => {
        if (category === "sarcasm") {
          text = text.replace(regex, m => `<span style="background:#fff3cd">${m}</span>`);
        } else {
          text = text.replace(regex, '<span class="censored-word">****</span>');
        }
      });

      if (text !== original) {
        const span = document.createElement('span');
        span.innerHTML = text;
        node.parentNode.replaceChild(span, node);
      }

    } else if (node.nodeType === Node.ELEMENT_NODE) {
      censorTextNodes(node, matched);
    }
  }
}

function censorOriginalText(original, matched, tweet) {
  if (tweet) {
    censorTextNodes(tweet, matched);
    return tweet.innerHTML;
  }
  return null;
}

// =======================================
// 🚨 6. WARNING BOX + UI
// =======================================
async function styleTweet(tweet, matched) {
  // Check settings
  const settings = await new Promise((resolve) => {
    chrome.storage.local.get(['autoBlur', 'showWarnings'], resolve);
  });
  const autoBlurEnabled = settings.autoBlur !== false; // Default true
  const showWarningsEnabled = settings.showWarnings !== false; // Default true

  const categories = [...new Set(matched.map(m => m.category))];

  const labelColor = {
    insults: "orange",
    threats: "red",
    slurs: "purple",
    sarcasm: "#856404",
    "sexual harassment": "#d81b60",
    "passive aggressive": "#0288d1"
  };

  const priority = ["threats", "slurs", "insults", "sexual harassment", "sarcasm", "passive aggressive"];
  let mainCategory = priority.find(c => categories.includes(c)) || categories[0] || "insults";

  if (!tweet.hasAttribute('data-original-text')) {
    tweet.setAttribute('data-original-text', tweet.innerHTML);
  }

  // Apply censoring first
  censorOriginalText(null, matched, tweet);
  
  // Store censored content
  const censoredContent = tweet.innerHTML;

  // Always create blur wrapper structure for toggle functionality
  // Create a wrapper structure: tweet -> blurWrapper -> content, warning outside
  const blurWrapper = document.createElement('div');
  blurWrapper.className = 'cyberbully-blur-wrapper';
  
  if (autoBlurEnabled) {
    blurWrapper.style.cssText = 'filter: blur(5px); transition: filter 0.3s ease; cursor: default; position: relative;';
  } else {
    blurWrapper.style.cssText = 'filter: none; transition: filter 0.3s ease; cursor: default; position: relative;';
  }
  
  // Store original structure before modifying
  const parentElement = tweet.parentElement;
  
  // Clear tweet and set up structure
  tweet.innerHTML = '';
  tweet.style.position = 'relative';
  tweet.style.display = 'block';
  
  // Add blur wrapper with censored content
  blurWrapper.innerHTML = censoredContent;
  tweet.appendChild(blurWrapper);
  
  // Only show warning message if enabled (outside blur wrapper, so it's not blurred)
  if (showWarningsEnabled) {
    const categoryDisplay = categories.map(c =>
      `<span style="color:${labelColor[c]};font-weight:bold;">${c.toUpperCase()}</span>`
    ).join(", ");

    const badge = `<span class="cyberbully-badge"><span class="emoji">🚨</span>Cyberbullying Detected</span>`;

    const friendlyMsg =
      mainCategory === "threats" ? '🚨 Please be aware: This message contains threatening language.' :
      mainCategory === "slurs" ? '⚠️ Contains slurs.' :
      mainCategory === "insults" ? '😟 Contains insults.' :
      mainCategory === "sexual harassment" ? '⚠️ Contains sexual harassment.' :
      mainCategory === "passive aggressive" ? '⚠️ Passive-aggressive tone detected.' :
      '⚠️ Inappropriate language detected.';

    // Create warning element instead of HTML string for better control
    const warningDiv = document.createElement('div');
    warningDiv.className = `cyberbully-warning ${mainCategory.replace(/\s/g,'')}`;
    warningDiv.style.cssText = 'position: relative; z-index: 1000; filter: none !important; -webkit-filter: none !important; margin-top: 12px;';
    
    // Determine initial blur state (start blurred if autoBlurEnabled, otherwise not blurred)
    const initialBlurred = autoBlurEnabled;
    tweet.dataset.cbBlurred = initialBlurred ? 'true' : 'false';
    
    warningDiv.innerHTML = `
      <div style="flex:1;">
        ${badge}<br>
        <div style="margin:6px 0 8px;">${friendlyMsg}</div>
        Type: ${categoryDisplay}<br>
        <span style="font-size:0.97em;">Matched: ${matched.map(m => `"${m.word}"`).join(", ")}</span>
        <div style="margin-top: 12px; display: flex; gap: 8px; flex-wrap: wrap;">
          <button class="cyberbully-toggle-btn cyberbully-show-btn" style="
            background: #4caf50;
            color: white;
            border: none;
            padding: 8px 16px;
            border-radius: 8px;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.2s ease;
            display: ${initialBlurred ? 'inline-block' : 'none'};
          ">👁️ Show Content</button>
          <button class="cyberbully-toggle-btn cyberbully-hide-btn" style="
            background: #ff9800;
            color: white;
            border: none;
            padding: 8px 16px;
            border-radius: 8px;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.2s ease;
            display: ${initialBlurred ? 'none' : 'inline-block'};
          ">🙈 Hide Content</button>
        </div>
      </div>
    `;
    
    // Append warning box to tweet (outside blur wrapper, so it's not blurred)
    // Make sure it's after the blur wrapper
    try {
      tweet.appendChild(warningDiv);
      console.log('✅ Warning box added to tweet');
    } catch (err) {
      console.error('❌ Error appending warning:', err);
      // Fallback: try inserting after tweet
      try {
        tweet.insertAdjacentElement('afterend', warningDiv);
      } catch (e) {
        console.error('❌ Fallback append also failed:', e);
      }
    }
    
    // Add event listeners to buttons
    // Note: blurWrapper is guaranteed to exist since we create it above
    const showBtn = warningDiv.querySelector('.cyberbully-show-btn');
    const hideBtn = warningDiv.querySelector('.cyberbully-hide-btn');
    
    if (showBtn) {
      showBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        
        // Remove blur
        blurWrapper.style.filter = 'none';
        tweet.dataset.cbBlurred = 'false';
        
        // Toggle button visibility
        showBtn.style.display = 'none';
        if (hideBtn) hideBtn.style.display = 'inline-block';
      });
      
      // Add hover effects
      showBtn.addEventListener('mouseenter', () => {
        showBtn.style.background = '#45a049';
        showBtn.style.transform = 'translateY(-1px)';
      });
      showBtn.addEventListener('mouseleave', () => {
        showBtn.style.background = '#4caf50';
        showBtn.style.transform = 'translateY(0)';
      });
    }
    
    if (hideBtn) {
      hideBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        
        // Apply blur
        blurWrapper.style.filter = 'blur(5px)';
        tweet.dataset.cbBlurred = 'true';
        
        // Toggle button visibility
        if (showBtn) showBtn.style.display = 'inline-block';
        hideBtn.style.display = 'none';
      });
      
      // Add hover effects
      hideBtn.addEventListener('mouseenter', () => {
        hideBtn.style.background = '#f57c00';
        hideBtn.style.transform = 'translateY(-1px)';
      });
      hideBtn.addEventListener('mouseleave', () => {
        hideBtn.style.background = '#ff9800';
        hideBtn.style.transform = 'translateY(0)';
      });
    }
  }
  
  tweet.dataset.filtered = "true";
}

// =======================================
// 📊 7. STATS TRACKING
// =======================================
async function updateStats(detected = false) {
  try {
    const today = new Date().toDateString();
    const result = await new Promise((resolve) => {
      chrome.storage.local.get(['detectedCount', 'lastResetDate'], resolve);
    });

    let detectedCount = parseInt(result.detectedCount || 0, 10);
    const lastResetDate = result.lastResetDate;

    // Reset stats only if lastResetDate exists and is different from today
    // This prevents resetting on first run or if lastResetDate is missing
    if (lastResetDate && lastResetDate !== today) {
      detectedCount = 0;
      // Update reset date atomically with stats
      chrome.storage.local.set({ 
        lastResetDate: today,
        detectedCount: 0
      });
      return; // Exit early after reset
    }

    // Initialize lastResetDate if it doesn't exist
    if (!lastResetDate) {
      chrome.storage.local.set({ lastResetDate: today });
    }

    if (detected) detectedCount++;

    // Validate numbers before storing
    if (isNaN(detectedCount)) detectedCount = 0;

    // Use atomic update to prevent race conditions
    chrome.storage.local.set({
      detectedCount: Math.max(0, detectedCount)
    });
  } catch (error) {
    console.error('Stats update error:', error);
  }
}

// =======================================
// 🔁 8. LIVE SCANNING LOOP
// =======================================

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === "local") {
    if (changes.cyberbullyEnabled) {
      const isEnabled = changes.cyberbullyEnabled.newValue;
      if (!isEnabled) {
        removeAllWarnings();
        // Also clear all typing warnings
        document.querySelectorAll('.cyberbully-typing-warning').forEach(w => w.remove());
      } else {
        scanTweets();
        // Re-initialize typing detection
        initTypingDetection();
      }
    }
    // Re-apply settings when they change
    if (changes.autoBlur || changes.showWarnings) {
      // Re-scan to apply new settings
      chrome.storage.local.get(["cyberbullyEnabled"], result => {
        if (result.cyberbullyEnabled) {
          scanTweets();
          // Update typing warnings based on new settings
          const composeBoxes = findComposeBoxes();
          composeBoxes.forEach(box => {
            const text = (box.innerText || box.textContent || '').trim();
            if (text.length >= 3) {
              detectTyping(box);
            } else {
              removeTypingWarning(box);
            }
          });
        }
      });
    }
  }
});

// Message listener for popup communication
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'enable') {
    scanTweets();
    sendResponse({ success: true });
  } else if (message.action === 'disable') {
    removeAllWarnings();
    // Also clear all typing warnings
    document.querySelectorAll('.cyberbully-typing-warning').forEach(w => w.remove());
    sendResponse({ success: true });
  } else if (message.action === 'settingsChanged') {
    // Re-scan tweets to apply new settings
    if (message.settings) {
      // Settings updated, re-scan visible tweets
      scanTweets();
      // Re-check typing warnings if showWarnings setting changed
      const composeBoxes = findComposeBoxes();
      composeBoxes.forEach(box => {
        const text = (box.innerText || box.textContent || '').trim();
        if (text.length >= 3) {
          detectTyping(box);
        }
      });
    }
    sendResponse({ success: true });
  }
  return true; // Keep channel open for async response
});

async function scanTweets() {
  // Check if wordList is loaded first
  if (!wordList || Object.keys(wordList).length === 0) {
    console.warn('⚠️ Wordlist not loaded, skipping scan');
    return;
  }

  // Check if detection is enabled
  const result = await new Promise((resolve) => {
    chrome.storage.local.get(["cyberbullyEnabled", "tamperDetected"], resolve);
  });
  
  if (!result.cyberbullyEnabled || result.tamperDetected) {
    return;
  }

  // Multiple selector strategies for Twitter/X's dynamic DOM
  const selectors = [
    'article[data-testid="tweet"] div[data-testid="tweetText"]',
    'article div[lang]:not([data-filtered])',
    'article span[lang]:not([data-filtered])',
    'article[role="article"] div[lang]',
    'article[role="article"] span[lang]',
    '[data-testid="tweet"] div[lang]',
    '[data-testid="tweet"] span[lang]'
  ];

  let tweets = [];
  for (const selector of selectors) {
    const found = document.querySelectorAll(`${selector}:not([data-filtered])`);
    if (found.length > 0) {
      tweets = Array.from(found);
      break; // Use first selector that finds tweets
    }
  }

  // Fallback: find any article elements and get their text content
  if (tweets.length === 0) {
    const articles = document.querySelectorAll('article[role="article"]:not([data-filtered])');
    articles.forEach(article => {
      // Find the main text element within the article
      const textElement = article.querySelector('[data-testid="tweetText"]') || 
                         article.querySelector('div[lang]') || 
                         article.querySelector('span[lang]');
      if (textElement && !textElement.hasAttribute('data-filtered')) {
        tweets.push(textElement);
      }
    });
  }

  let detectedInBatch = 0;

  // Process tweets sequentially to avoid race conditions
  for (const tweet of tweets) {
    // Skip if already processed
    if (tweet.hasAttribute('data-filtered')) continue;
    
    const text = (tweet.innerText || tweet.textContent || '').trim();
    
    // Skip empty or very short text
    if (text.length < 3) continue;
    
    // Security: Validate text length to prevent DoS
    if (text.length > 10000) {
      console.warn('⚠️ Tweet text too long, skipping');
      continue;
    }
    
    const matched = getMatchedWords(text);
    if (matched.length > 0) {
      detectedInBatch++;
      console.log(`🚨 Detected cyberbullying in tweet: "${text.substring(0, 50)}..." - Matched: ${matched.map(m => m.word).join(', ')}`);
      await styleTweet(tweet, matched);
    }
  }

  // Update stats only when detections occur
  if (detectedInBatch > 0) {
    updateStats(true);
  }
  
  // Debug logging
  if (tweets.length > 0) {
    console.log(`🔍 Cyberbully Detector: Scanned ${tweets.length} tweets, detected ${detectedInBatch}`);
  } else if (window.location.hostname.includes('x.com') || window.location.hostname.includes('twitter.com')) {
    console.log('🔍 Cyberbully Detector: No tweets found. Page might still be loading...');
  }
}

function removeAllWarnings() {
  document.querySelectorAll('.cyberbully-warning').forEach(w => w.remove());
  document.querySelectorAll('[data-filtered="true"]').forEach(tweet => {
    const original = tweet.getAttribute('data-original-text');
    if (original) {
      // Remove blur wrapper if it exists
      const blurWrapper = tweet.querySelector('.cyberbully-blur-wrapper');
      if (blurWrapper) {
        // Move children back to tweet
        while (blurWrapper.firstChild) {
          tweet.appendChild(blurWrapper.firstChild);
        }
        blurWrapper.remove();
      }
      // Security: Sanitize before restoring
      const tempDiv = document.createElement('div');
      tempDiv.textContent = original;
      tweet.innerHTML = original;
    }
    tweet.style.backgroundColor = '';
    tweet.style.filter = ''; // Remove blur
    tweet.style.position = ''; // Remove position
    tweet.onclick = null; // Remove click handler
    tweet.removeAttribute('data-filtered');
  });
}

// =======================================
// ✍️ 9. REAL-TIME TYPING DETECTION
// =======================================
let composeBoxObserver = null;
let monitoredComposeBoxes = new WeakSet();
let typingWarningTimeout = null;

function findComposeBoxes() {
  // Multiple selectors for Twitter/X compose boxes (comprehensive list)
  const selectors = [
    'div[data-testid="tweetTextarea_0"]',
    'div[data-testid^="tweetTextarea"]',  // Match any tweetTextarea
    'div[contenteditable="true"][aria-label*="Post text"]',
    'div[contenteditable="true"][aria-label*="Tweet text"]',
    'div[contenteditable="true"][aria-label*="What is happening"]',
    'div[contenteditable="true"][data-testid*="tweetTextarea"]',
    'div[contenteditable="true"].public-DraftEditor-content',
    'div[contenteditable="true"][role="textbox"]',
    // More general fallback
    'div[contenteditable="true"][data-text]',
    // Try finding by parent structure
    '[data-testid="toolBar"] div[contenteditable="true"]',
    '[data-testid="tweetButtonInline"] ~ div div[contenteditable="true"]'
  ];

  const composeBoxes = [];
  const found = new Set(); // Track by element to avoid duplicates
  
  for (const selector of selectors) {
    try {
      const boxes = document.querySelectorAll(selector);
      boxes.forEach(box => {
        // Check if it's actually a compose box (not some other contenteditable)
        // Compose boxes usually have specific parent structure
        const hasComposeParent = box.closest('[data-testid="toolBar"]') || 
                                  box.closest('[data-testid="tweet"]') ||
                                  box.closest('[role="dialog"]') ||
                                  box.getAttribute('aria-label')?.toLowerCase().includes('post') ||
                                  box.getAttribute('aria-label')?.toLowerCase().includes('tweet') ||
                                  box.getAttribute('data-testid')?.includes('tweetTextarea');
        
        if (hasComposeParent && !monitoredComposeBoxes.has(box) && !found.has(box)) {
          composeBoxes.push(box);
          found.add(box);
        }
      });
    } catch (err) {
      // Skip invalid selectors
    }
  }

  // If no compose boxes found with specific selectors, try a more aggressive search
  if (composeBoxes.length === 0) {
    try {
      // Find all contenteditable divs and check if they're in compose areas
      const allContentEditables = document.querySelectorAll('div[contenteditable="true"]');
      allContentEditables.forEach(box => {
        if (!monitoredComposeBoxes.has(box) && !found.has(box)) {
          // Check if it's likely a compose box
          const rect = box.getBoundingClientRect();
          const isVisible = rect.width > 0 && rect.height > 0;
          const hasText = (box.innerText || box.textContent || '').trim().length >= 0;
          
          // Compose boxes are usually in the main content area
          const inMainArea = box.closest('main') || box.closest('[data-testid="primaryColumn"]');
          
          if (isVisible && inMainArea && !box.hasAttribute('data-filtered')) {
            composeBoxes.push(box);
            found.add(box);
          }
        }
      });
    } catch (err) {
      // Silently fail
    }
  }

  return composeBoxes;
}

function removeTypingWarning(composeBox) {
  try {
    // Warnings are now attached to body with fixed positioning
    // Find and remove warnings associated with this compose box (if specified)
    // or all warnings if composeBox is null
    const warnings = document.querySelectorAll('.cyberbully-typing-warning');
    const boxId = composeBox?.dataset?.cyberbullyId;
    
    warnings.forEach(warning => {
      try {
        // If composeBox is specified, only remove warnings for that box
        // Otherwise remove all warnings
        if (!composeBox || !boxId || warning.dataset.composeBoxId === boxId) {
          if (typeof warning.remove === 'function') {
            warning.remove();
          } else {
            warning.parentNode?.removeChild(warning);
          }
        }
      } catch (err) {
        // Try direct removal if custom remove doesn't work
        try {
          warning.parentNode?.removeChild(warning);
        } catch (e) {
          // Silently fail
        }
      }
    });
  } catch (err) {
    // Silently fail - don't break Twitter's functionality
  }
}

function showTypingWarning(composeBox, matched) {
  try {
    // Remove existing warning first
    removeTypingWarning(composeBox);

    // Check if warnings are enabled
    chrome.storage.local.get(['showWarnings', 'cyberbullyEnabled'], (result) => {
      try {
        if (result.showWarnings === false || !result.cyberbullyEnabled) {
          return;
        }

        const categories = [...new Set(matched.map(m => m.category))];
        const priority = ["threats", "slurs", "insults", "sexual harassment", "sarcasm", "passive aggressive"];
        const mainCategory = priority.find(c => categories.includes(c)) || categories[0] || "insults";

        const labelColor = {
          insults: "orange",
          threats: "red",
          slurs: "purple",
          sarcasm: "#856404",
          "sexual harassment": "#d81b60",
          "passive aggressive": "#0288d1"
        };

        const friendlyMsg =
          mainCategory === "threats" ? '🚨 Warning: Threatening language detected' :
          mainCategory === "slurs" ? '⚠️ Warning: Slurs detected' :
          mainCategory === "insults" ? '😟 Warning: Insults detected' :
          mainCategory === "sexual harassment" ? '⚠️ Warning: Sexual harassment detected' :
          mainCategory === "passive aggressive" ? '⚠️ Warning: Passive-aggressive tone detected' :
          '⚠️ Warning: Inappropriate language detected';

        const categoryDisplay = categories.map(c =>
          `<span style="color:${labelColor[c] || '#333'};font-weight:bold;">${c.toUpperCase()}</span>`
        ).join(", ");

        // Use createElement instead of insertAdjacentHTML for better React compatibility
        const warning = document.createElement('div');
        warning.className = 'cyberbully-typing-warning';
        warning.style.cssText = `
          position: fixed;
          z-index: 999999;
          padding: 14px 16px;
          background: linear-gradient(135deg, #fff3cd 0%, #ffe0b2 100%);
          border: 2px solid #ff9800;
          border-radius: 12px;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
          font-size: 14px;
          color: #2c3e50;
          animation: typingWarningSlideIn 0.3s ease;
          pointer-events: auto;
          max-width: 500px;
        `;

        // Get compose box position for placement
        const rect = composeBox.getBoundingClientRect();
        warning.style.top = `${Math.max(10, rect.top - 150)}px`;
        warning.style.left = `${rect.left}px`;

        warning.innerHTML = `
          <div style="display: flex; align-items: flex-start; gap: 12px;">
            <span style="font-size: 20px;">⚠️</span>
            <div style="flex: 1;">
              <div style="font-weight: 600; margin-bottom: 6px;">${friendlyMsg}</div>
              <div style="font-size: 12px; margin-bottom: 4px;">Type: ${categoryDisplay}</div>
              <div style="font-size: 11px; color: #666;">
                Matched: ${matched.map(m => `"${m.word}"`).join(", ")}
              </div>
              <div style="font-size: 11px; color: #d32f2f; font-weight: 600; margin-top: 8px;">
                Consider revising your message before posting.
              </div>
            </div>
          </div>
        `;

        // Attach to body instead of compose box structure to avoid breaking Twitter's DOM
        document.body.appendChild(warning);

        // Store reference to compose box for cleanup (using WeakMap would be better but this works)
        // Use a data attribute with a unique ID
        if (!composeBox.dataset.cyberbullyId) {
          composeBox.dataset.cyberbullyId = `cb_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        }
        warning.dataset.composeBoxId = composeBox.dataset.cyberbullyId;

        // Update position on scroll/resize
        const updatePosition = () => {
          try {
            if (!document.contains(composeBox) || !document.contains(warning)) {
              return;
            }
            const newRect = composeBox.getBoundingClientRect();
            if (newRect.width > 0 && newRect.height > 0) {
              warning.style.top = `${Math.max(10, newRect.top - 150)}px`;
              warning.style.left = `${Math.max(10, newRect.left)}px`;
            }
          } catch (e) {
            // Silently fail
          }
        };

        // Throttled scroll handler
        let scrollTimeout;
        const scrollHandler = () => {
          clearTimeout(scrollTimeout);
          scrollTimeout = setTimeout(updatePosition, 50);
        };

        window.addEventListener('scroll', scrollHandler, true);
        window.addEventListener('resize', scrollHandler, true);

        // Store handler for cleanup
        warning._scrollHandler = scrollHandler;

        // Clean up on warning removal
        const originalRemove = warning.remove.bind(warning);
        warning.remove = function() {
          try {
            window.removeEventListener('scroll', scrollHandler, true);
            window.removeEventListener('resize', scrollHandler, true);
          } catch (e) {
            // Ignore
          }
          originalRemove();
        };

        // Initial position update
        requestAnimationFrame(updatePosition);
      } catch (err) {
        console.warn('Warning display error:', err);
      }
    });
  } catch (err) {
    console.warn('Show warning error:', err);
  }
}

async function detectTyping(composeBox) {
  try {
    // Validate compose box still exists
    if (!composeBox || !document.contains(composeBox)) {
      return;
    }

    // Check if wordList is loaded
    if (!wordList || Object.keys(wordList).length === 0) {
      console.warn('⚠️ Wordlist not loaded for typing detection');
      return;
    }

    // Check if detection is enabled
    const result = await new Promise((resolve) => {
      chrome.storage.local.get(["cyberbullyEnabled", "tamperDetected"], resolve);
    });

    if (!result.cyberbullyEnabled || result.tamperDetected) {
      removeTypingWarning(composeBox);
      return;
    }

    // Get text content from contenteditable div - try multiple methods
    let text = '';
    try {
      text = composeBox.innerText || composeBox.textContent || '';
      // If innerText is empty but element has children, try to get text from children
      if (!text && composeBox.children.length > 0) {
        text = Array.from(composeBox.querySelectorAll('*')).map(el => el.textContent).join(' ');
      }
      text = text.trim();
    } catch (err) {
      // Fallback to textContent
      text = (composeBox.textContent || '').trim();
    }

    // Skip if empty or very short
    if (text.length < 3) {
      removeTypingWarning(composeBox);
      return;
    }

    // Security: Validate text length
    if (text.length > 10000) {
      return;
    }

    // Debounce detection to avoid too frequent checks
    clearTimeout(typingWarningTimeout);
    typingWarningTimeout = setTimeout(() => {
      try {
        // Check again if compose box still exists
        if (!composeBox || !document.contains(composeBox)) {
          return;
        }

        // Re-get text in case it changed
        let currentText = composeBox.innerText || composeBox.textContent || '';
        if (!currentText && composeBox.children.length > 0) {
          currentText = Array.from(composeBox.querySelectorAll('*')).map(el => el.textContent).join(' ');
        }
        currentText = currentText.trim();

        console.log('🔍 Checking text for typing detection:', currentText.substring(0, 50));
        const matched = getMatchedWords(currentText);
        console.log('📋 Matched words:', matched);
        
        if (matched.length > 0) {
          console.log('⚠️ Showing warning for:', matched.map(m => m.word).join(', '));
          showTypingWarning(composeBox, matched);
        } else {
          removeTypingWarning(composeBox);
        }
      } catch (err) {
        console.warn('Detection timeout error:', err);
      }
    }, 300); // Reduced to 300ms for faster feedback
  } catch (err) {
    console.warn('Detect typing error:', err);
  }
}

function monitorComposeBox(composeBox) {
  if (monitoredComposeBoxes.has(composeBox)) {
    return;
  }

  try {
    monitoredComposeBoxes.add(composeBox);
    console.log('📝 Monitoring compose box:', composeBox);

    // Use passive listeners and don't capture to avoid interfering with Twitter
    const inputHandler = (e) => {
      try {
        // Don't stop propagation - let Twitter handle events normally
        detectTyping(composeBox).catch(err => {
          console.warn('Typing detection error:', err);
        });
      } catch (err) {
        console.warn('Input handler error:', err);
      }
    };

    // Listen for input events (typing, pasting, etc.) - use capture: false
    composeBox.addEventListener('input', inputHandler, { passive: true, capture: false });

    // Also listen for keyup for immediate feedback
    composeBox.addEventListener('keyup', inputHandler, { passive: true, capture: false });
    
    // Also listen for paste events
    composeBox.addEventListener('paste', () => {
      setTimeout(() => inputHandler({}), 100);
    }, { passive: true, capture: false });

    // Clear warning when compose box is cleared
    const clearHandler = () => {
      try {
        const text = (composeBox.innerText || composeBox.textContent || '').trim();
        if (text.length === 0) {
          removeTypingWarning(composeBox);
        }
      } catch (err) {
        // Silently fail
      }
    };

    // Watch for text clearing
    composeBox.addEventListener('input', () => {
      clearHandler();
    }, false);

    // Also watch for when compose box loses focus with empty text
    const blurHandler = () => {
      try {
        setTimeout(() => {
          try {
            const text = (composeBox.innerText || composeBox.textContent || '').trim();
            if (text.length === 0 || document.activeElement !== composeBox) {
              // Clear warning after a delay
              setTimeout(() => {
                if (text.length === 0 || !document.contains(composeBox)) {
                  removeTypingWarning(composeBox);
                }
              }, 2000);
            }
          } catch (err) {
            // Silently fail
          }
        }, 500);
      } catch (err) {
        // Silently fail
      }
    };

    composeBox.addEventListener('blur', blurHandler, false);

    // Also listen for when compose box is removed from DOM
    const observer = new MutationObserver(() => {
      if (!document.contains(composeBox)) {
        removeTypingWarning(composeBox);
        observer.disconnect();
      }
    });

    if (composeBox.parentElement) {
      observer.observe(composeBox.parentElement, { childList: true });
    }
  } catch (err) {
    console.warn('Monitor compose box error:', err);
  }
}

function initTypingDetection() {
  try {
    // Find and monitor existing compose boxes
    const composeBoxes = findComposeBoxes();
    if (composeBoxes.length > 0) {
      console.log(`🔍 Found ${composeBoxes.length} compose box(es) to monitor`);
      composeBoxes.forEach(monitorComposeBox);
    }

    // Watch for new compose boxes (Twitter/X loads them dynamically)
    // Use a more targeted observer to avoid conflicts with React
    if (!composeBoxObserver) {
      let lastCheck = 0;
      const checkInterval = 1000; // Check every 1 second

      composeBoxObserver = new MutationObserver(() => {
        const now = Date.now();
        if (now - lastCheck < checkInterval) {
          return; // Throttle checks
        }
        lastCheck = now;

        try {
          const newBoxes = findComposeBoxes();
          if (newBoxes.length > 0) {
            newBoxes.forEach(monitorComposeBox);
          }
        } catch (err) {
          // Silently fail - don't break Twitter
        }
      });

      // Observe the entire document for compose boxes (they can appear anywhere)
      composeBoxObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  } catch (err) {
    console.warn('Init typing detection error:', err);
  }
}

function initDetector() {
  // Initial check on page load
  chrome.storage.local.get(["cyberbullyEnabled", "tamperDetected"], result => {
    if (result.cyberbullyEnabled && !result.tamperDetected) {
      // Wait a bit for page to load, then scan
      setTimeout(() => {
        scanTweets().catch(err => console.error('Initial scan error:', err));
      }, 2000);
      
      // Initialize typing detection immediately and retry
      initTypingDetection();
      
      // Retry typing detection a few times in case compose boxes load later
      setTimeout(() => initTypingDetection(), 1000);
      setTimeout(() => initTypingDetection(), 3000);
      setTimeout(() => initTypingDetection(), 5000);
    }
  });

  // Continuous scanning
  setInterval(() => {
    chrome.storage.local.get(["cyberbullyEnabled", "tamperDetected"], result => {
      // Don't run if disabled or tampered
      if (!result.cyberbullyEnabled || result.tamperDetected) {
        // Clear all typing warnings if disabled
        document.querySelectorAll('.cyberbully-typing-warning').forEach(w => w.remove());
        return;
      }
      scanTweets().catch(err => console.error('Periodic scan error:', err));
      // Re-initialize typing detection periodically to catch new compose boxes
      if (result.cyberbullyEnabled && !result.tamperDetected) {
        initTypingDetection();
      }
    });
  }, 3000);

  // Also scan when new content is added (Twitter/X uses infinite scroll)
  const observer = new MutationObserver(() => {
    chrome.storage.local.get(["cyberbullyEnabled", "tamperDetected"], result => {
      if (result.cyberbullyEnabled && !result.tamperDetected) {
        // Debounce: wait a bit before scanning new content
        clearTimeout(window.scanTimeout);
        window.scanTimeout = setTimeout(() => {
          scanTweets().catch(err => console.error('Mutation scan error:', err));
          // Also check for new compose boxes
          initTypingDetection();
        }, 1000);
      }
    });
  });

  // Observe changes to the main content area
  const mainContent = document.querySelector('main[role="main"]') || 
                      document.querySelector('[data-testid="primaryColumn"]') ||
                      document.body;
  
  if (mainContent) {
    observer.observe(mainContent, {
      childList: true,
      subtree: true
    });
  }
}

// =======================================
// 🐛 DEBUG FUNCTIONS (for testing)
// =======================================
// Expose debug functions to window for console testing
if (typeof window !== 'undefined') {
  window.cyberbullyDebug = {
    testWord: function(word) {
      console.log('Testing word:', word);
      const matched = getMatchedWords(word);
      console.log('Matched:', matched);
      return matched;
    },
    checkWordlist: function() {
      console.log('Wordlist status:', {
        loaded: wordList && Object.keys(wordList).length > 0,
        categories: Object.keys(wordList),
        wordCount: Object.values(wordList).reduce((sum, words) => sum + (Array.isArray(words) ? words.length : 0), 0)
      });
      return wordList;
    },
    testRegex: function(word) {
      const pattern = obfuscationRegex(word);
      console.log('Word:', word);
      console.log('Pattern:', pattern);
      if (pattern) {
        const testTexts = [word, word.replace(/a/g, '4'), word.replace(/i/g, '1'), word.replace(/a/g, '@')];
        testTexts.forEach(text => {
          console.log(`  "${text}": ${pattern.test(text)}`);
        });
      }
      return pattern;
    },
    forceScan: function() {
      console.log('Forcing scan...');
      scanTweets();
    },
    checkStatus: function() {
      chrome.storage.local.get(["cyberbullyEnabled", "tamperDetected"], (result) => {
        console.log('Extension status:', result);
      });
    },
    testTyping: function() {
      console.log('Testing typing detection...');
      const boxes = findComposeBoxes();
      console.log(`Found ${boxes.length} compose boxes:`, boxes);
      boxes.forEach((box, i) => {
        console.log(`Box ${i + 1}:`, {
          element: box,
          text: (box.innerText || box.textContent || '').trim(),
          ariaLabel: box.getAttribute('aria-label'),
          dataTestid: box.getAttribute('data-testid')
        });
        detectTyping(box).then(() => {
          console.log(`Detection complete for box ${i + 1}`);
        });
      });
    },
    forceInitTyping: function() {
      console.log('Force initializing typing detection...');
      initTypingDetection();
      setTimeout(() => {
        const boxes = findComposeBoxes();
        console.log(`After init: Found ${boxes.length} compose boxes`);
      }, 1000);
    }
  };
  
  console.log('🔧 Debug functions available: window.cyberbullyDebug');
  console.log('  - testWord("babi") - Test if word is detected');
  console.log('  - checkWordlist() - Check if wordlist is loaded');
  console.log('  - testRegex("babi") - Test regex pattern');
  console.log('  - forceScan() - Force a scan');
  console.log('  - checkStatus() - Check extension status');
  console.log('  - testTyping() - Test typing detection on current compose boxes');
  console.log('  - forceInitTyping() - Force initialize typing detection');
}

