import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

async function getBrowser() {
  const options = { headless: true };
  if (process.platform === 'win32') {
    const bravePath = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
    if (fs.existsSync(bravePath)) {
      options.executablePath = bravePath;
    }
  }
  return chromium.launch(options);
}

async function runQA() {
  console.log('⚡ Starting Antigravity Telemetry & QA Pulse...');
  const configPath = path.join(ROOT_DIR, 'portfolio-sites.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(`Config file not found at: ${configPath}`);
  }

  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const sites = config.monitoredSites || [];

  let browser;
  try {
    browser = await getBrowser();
  } catch (err) {
    console.warn('⚠️ Could not launch standard Playwright browser directly:', err.message);
    console.warn('Attempting standard chromium launch without custom executable...');
    browser = await chromium.launch({ headless: true });
  }

  const results = [];
  let totalLatency = 0;
  let activeCount = 0;

  for (const site of sites) {
    // Skip template placeholders
    if (site.url.includes('YOUR-') || site.url.includes('placeholder')) {
      console.log(`⏩ Skipping placeholder URL: ${site.name} (${site.url})`);
      results.push({
        id: site.id,
        name: site.name,
        url: site.url,
        status: 'SKIPPED',
        note: 'Configured as placeholder',
        latencyMs: null,
        httpStatus: null,
        landmarksVerified: [],
        consoleErrors: [],
      });
      continue;
    }

    console.log(`🔍 Auditing [${site.name}] -> ${site.url}...`);
    const page = await browser.newPage();
    const consoleErrors = [];
    const pageErrors = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const startTime = Date.now();
    let httpStatus = 0;
    let success = false;
    let ttfbMs = 0;

    try {
      const response = await page.goto(site.url, {
        waitUntil: 'domcontentloaded',
        timeout: 25000,
      });

      const endTime = Date.now();
      const latencyMs = endTime - startTime;
      httpStatus = response ? response.status() : 0;

      // Extract high-precision navigation timing
      const navTiming = await page.evaluate(() => {
        const perf = performance.getEntriesByType('navigation')[0];
        if (perf) {
          return {
            ttfb: Math.round(perf.responseStart - perf.requestStart),
            domContentLoaded: Math.round(perf.domContentLoadedEventEnd - perf.startTime),
          };
        }
        return null;
      });

      ttfbMs = navTiming?.ttfb || latencyMs;

      // Verify Landmark Elements
      const landmarksVerified = [];
      for (const selector of site.expectedLandmarks || ['body']) {
        const el = await page.$(selector);
        landmarksVerified.push({
          selector,
          exists: !!el,
        });
      }

      const allLandmarksPresent = landmarksVerified.every((l) => l.exists);
      const isStatusOk = httpStatus >= 200 && httpStatus < 400;
      const isClean = consoleErrors.length === 0 && pageErrors.length === 0;

      success = isStatusOk && allLandmarksPresent;
      totalLatency += latencyMs;
      activeCount++;

      results.push({
        id: site.id,
        name: site.name,
        url: site.url,
        status: success ? 'PASS' : 'WARN',
        httpStatus,
        latencyMs,
        ttfbMs,
        landmarksVerified,
        consoleErrors: [...consoleErrors, ...pageErrors],
      });

      console.log(`   Status: ${httpStatus} | Latency: ${latencyMs}ms | Landmarks: ${allLandmarksPresent ? '100% OK' : 'MISSING'}`);
    } catch (err) {
      console.error(`   ❌ Failed to load ${site.url}:`, err.message);
      results.push({
        id: site.id,
        name: site.name,
        url: site.url,
        status: 'FAIL',
        httpStatus: 0,
        latencyMs: Date.now() - startTime,
        error: err.message,
        landmarksVerified: [],
        consoleErrors: [err.message],
      });
    } finally {
      await page.close();
    }
  }

  await browser.close();

  const avgLatency = activeCount > 0 ? Math.round(totalLatency / activeCount) : 0;
  const overallPassed = results.filter((r) => r.status === 'PASS').length;
  const overallFailed = results.filter((r) => r.status === 'FAIL').length;
  const overallStatus = overallFailed > 0 ? 'DEGRADED' : avgLatency > 900 ? 'LATENCY_WARN' : 'OPERATIONAL';

  const telemetryPayload = {
    generatedAt: new Date().toISOString(),
    systemStatus: overallStatus,
    summary: {
      totalMonitored: sites.length,
      activeAudited: activeCount,
      passed: overallPassed,
      failed: overallFailed,
      averageLatencyMs: avgLatency,
    },
    sites: results,
  };

  const publicDir = path.join(ROOT_DIR, 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  const outputPath = path.join(publicDir, 'qa-telemetry.json');
  fs.writeFileSync(outputPath, JSON.stringify(telemetryPayload, null, 2), 'utf-8');
  console.log(`\n✅ Telemetry payload written to: ${outputPath}`);
  console.log(`📊 Global Health: ${overallStatus} (${overallPassed}/${activeCount} passed, Avg: ${avgLatency}ms)\n`);
}

runQA().catch((err) => {
  console.error('Fatal QA error:', err);
  process.exit(1);
});
