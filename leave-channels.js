#!/usr/bin/env node

/**
 * Slack Channel Cleaner - CLI Tool
 * Leave multiple Slack channels at once
 * 
 * Usage:
 *   1. Get your Slack token (see instructions below)
 *   2. Run: SLACK_TOKEN=xoxc-... node leave-channels.js
 *   
 * Getting your token:
 *   1. Open Slack in your browser (not the app)
 *   2. Open DevTools (F12) → Network tab
 *   3. Type anything in a channel
 *   4. Look for a request to slack.com/api/*
 *   5. Find the 'token' parameter in the request (starts with xoxc-)
 *   6. Also grab the 'd' cookie value from Application → Cookies
 */

const readline = require('readline');
const https = require('https');

// Configuration
const SLACK_TOKEN = process.env.SLACK_TOKEN;
const SLACK_COOKIE = process.env.SLACK_COOKIE || ''; // The 'd' cookie for xoxc tokens

if (!SLACK_TOKEN) {
  console.error('\n❌ Error: SLACK_TOKEN environment variable is required\n');
  console.log('Usage:');
  console.log('  SLACK_TOKEN=xoxc-... SLACK_COOKIE=xoxd-... node leave-channels.js\n');
  console.log('How to get your token:');
  console.log('  1. Open Slack in your browser (app.slack.com)');
  console.log('  2. Open DevTools (F12) → Network tab');
  console.log('  3. Send a message or perform any action');
  console.log('  4. Find a request to api.slack.com, look for "token" in the payload');
  console.log('  5. Copy the token (starts with xoxc-)');
  console.log('  6. Go to Application → Cookies → Find the "d" cookie, copy its value\n');
  process.exit(1);
}

// ANSI colors for terminal output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

const c = (color, text) => `${colors[color]}${text}${colors.reset}`;

// Slack API helper
function slackRequest(method, params = {}) {
  return new Promise((resolve, reject) => {
    const postData = new URLSearchParams({ token: SLACK_TOKEN, ...params }).toString();
    
    const options = {
      hostname: 'slack.com',
      path: `/api/${method}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
      },
    };

    // Add cookie header if using xoxc token
    if (SLACK_TOKEN.startsWith('xoxc-') && SLACK_COOKIE) {
      options.headers['Cookie'] = `d=${SLACK_COOKIE}`;
    }

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.ok) {
            resolve(json);
          } else {
            reject(new Error(json.error || 'Unknown Slack API error'));
          }
        } catch (e) {
          reject(new Error('Failed to parse Slack response'));
        }
      });
    });

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

// Fetch all channels user is a member of
async function getMyChannels() {
  const channels = [];
  let cursor = '';
  
  console.log(c('dim', '\nFetching your channels...'));
  
  do {
    const params = {
      types: 'public_channel,private_channel',
      exclude_archived: true,
      limit: 200,
    };
    if (cursor) params.cursor = cursor;
    
    const result = await slackRequest('users.conversations', params);
    channels.push(...result.channels);
    cursor = result.response_metadata?.next_cursor || '';
    
    process.stdout.write(c('dim', `.`));
  } while (cursor);
  
  console.log(c('green', ` Found ${channels.length} channels\n`));
  
  return channels.sort((a, b) => a.name.localeCompare(b.name));
}

// Leave a channel
async function leaveChannel(channelId) {
  return slackRequest('conversations.leave', { channel: channelId });
}

// Interactive CLI
async function main() {
  console.log('\n' + c('bright', '🧹 Slack Channel Cleaner'));
  console.log(c('dim', '   Leave multiple channels at once\n'));

  try {
    // Verify token works
    const authTest = await slackRequest('auth.test');
    console.log(c('green', `✓ Authenticated as ${authTest.user} @ ${authTest.team}\n`));

    // Get channels
    const channels = await getMyChannels();
    
    if (channels.length === 0) {
      console.log(c('yellow', 'No channels found!'));
      return;
    }

    // Display channels with numbers
    console.log(c('bright', 'Your Channels:\n'));
    channels.forEach((ch, i) => {
      const prefix = ch.is_private ? '🔒' : '#';
      const num = String(i + 1).padStart(3, ' ');
      console.log(`  ${c('dim', num)}  ${prefix} ${ch.name}`);
    });

    // Prompt for selection
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const prompt = (question) => new Promise(resolve => rl.question(question, resolve));

    console.log('\n' + c('cyan', 'Selection options:'));
    console.log(c('dim', '  • Enter numbers separated by spaces: 1 5 12 23'));
    console.log(c('dim', '  • Enter a range: 10-20'));
    console.log(c('dim', '  • Combine: 1 5 10-20 30'));
    console.log(c('dim', '  • Search: /keyword (matches channel names)'));
    console.log(c('dim', '  • Type "list" to see channels again'));
    console.log(c('dim', '  • Type "quit" to exit\n'));

    let selectedChannels = new Set();

    while (true) {
      const input = await prompt(c('yellow', `Select channels to leave (${selectedChannels.size} selected): `));
      const trimmed = input.trim().toLowerCase();

      if (trimmed === 'quit' || trimmed === 'q') {
        console.log(c('dim', '\nGoodbye!'));
        rl.close();
        return;
      }

      if (trimmed === 'list' || trimmed === 'l') {
        channels.forEach((ch, i) => {
          const prefix = ch.is_private ? '🔒' : '#';
          const num = String(i + 1).padStart(3, ' ');
          const selected = selectedChannels.has(ch.id) ? c('red', ' ✓') : '';
          console.log(`  ${c('dim', num)}  ${prefix} ${ch.name}${selected}`);
        });
        continue;
      }

      if (trimmed === 'clear' || trimmed === 'c') {
        selectedChannels.clear();
        console.log(c('green', 'Selection cleared'));
        continue;
      }

      if (trimmed === 'done' || trimmed === 'd') {
        break;
      }

      // Search by keyword
      if (trimmed.startsWith('/')) {
        const keyword = trimmed.slice(1);
        const matches = channels.filter(ch => ch.name.toLowerCase().includes(keyword));
        if (matches.length === 0) {
          console.log(c('yellow', `No channels matching "${keyword}"`));
        } else {
          console.log(c('cyan', `Found ${matches.length} channels matching "${keyword}":`));
          matches.forEach(ch => {
            const idx = channels.indexOf(ch) + 1;
            const prefix = ch.is_private ? '🔒' : '#';
            const selected = selectedChannels.has(ch.id) ? c('red', ' ✓') : '';
            console.log(`  ${c('dim', String(idx).padStart(3, ' '))}  ${prefix} ${ch.name}${selected}`);
          });
          
          const addAll = await prompt(c('yellow', `Add all ${matches.length} to selection? (y/n): `));
          if (addAll.trim().toLowerCase() === 'y') {
            matches.forEach(ch => selectedChannels.add(ch.id));
            console.log(c('green', `Added ${matches.length} channels`));
          }
        }
        continue;
      }

      // Parse numbers and ranges
      const parts = input.trim().split(/\s+/);
      let added = 0;
      
      for (const part of parts) {
        if (part.includes('-')) {
          const [start, end] = part.split('-').map(Number);
          if (!isNaN(start) && !isNaN(end) && start <= end) {
            for (let i = start; i <= end; i++) {
              if (i >= 1 && i <= channels.length) {
                selectedChannels.add(channels[i - 1].id);
                added++;
              }
            }
          }
        } else {
          const num = parseInt(part, 10);
          if (!isNaN(num) && num >= 1 && num <= channels.length) {
            selectedChannels.add(channels[num - 1].id);
            added++;
          }
        }
      }

      if (added > 0) {
        console.log(c('green', `Added ${added} channels (${selectedChannels.size} total selected)`));
        console.log(c('dim', 'Type "done" when ready to leave channels, or continue selecting'));
      }
    }

    if (selectedChannels.size === 0) {
      console.log(c('yellow', '\nNo channels selected. Exiting.'));
      rl.close();
      return;
    }

    // Show what will be left
    console.log('\n' + c('red', c('bright', `Channels to leave (${selectedChannels.size}):`)));
    const toLeave = channels.filter(ch => selectedChannels.has(ch.id));
    toLeave.forEach(ch => {
      const prefix = ch.is_private ? '🔒' : '#';
      console.log(`  ${c('red', '•')} ${prefix} ${ch.name}`);
    });

    const hasPrivate = toLeave.some(ch => ch.is_private);
    if (hasPrivate) {
      console.log('\n' + c('yellow', '⚠️  Warning: Private channels require re-invitation to rejoin!'));
    }

    // Confirm
    const confirm = await prompt(c('red', `\nType "yes" to leave these ${selectedChannels.size} channels: `));
    
    if (confirm.trim().toLowerCase() !== 'yes') {
      console.log(c('dim', '\nCancelled.'));
      rl.close();
      return;
    }

    // Leave channels
    console.log('\n' + c('bright', 'Leaving channels...\n'));
    
    let success = 0;
    let failed = 0;

    for (const channel of toLeave) {
      const prefix = channel.is_private ? '🔒' : '#';
      process.stdout.write(`  Leaving ${prefix} ${channel.name}... `);
      
      try {
        await leaveChannel(channel.id);
        console.log(c('green', '✓'));
        success++;
      } catch (err) {
        console.log(c('red', `✗ ${err.message}`));
        failed++;
      }
      
      // Small delay to avoid rate limiting
      await new Promise(r => setTimeout(r, 200));
    }

    console.log('\n' + c('bright', '━'.repeat(40)));
    console.log(c('green', `  ✓ Left ${success} channels`));
    if (failed > 0) {
      console.log(c('red', `  ✗ Failed: ${failed} channels`));
    }
    console.log(c('bright', '━'.repeat(40)) + '\n');

    rl.close();

  } catch (err) {
    console.error(c('red', `\nError: ${err.message}`));
    if (err.message === 'invalid_auth' || err.message === 'not_authed') {
      console.log(c('yellow', '\nYour token may be expired. Get a fresh one from Slack in your browser.'));
    }
    process.exit(1);
  }
}

main();


