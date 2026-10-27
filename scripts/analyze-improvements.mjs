import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// Helper to locate any Lighthouse CI summary or report in .lighthouseci
function getLatestLighthouseReport() {
  const lhciDir = path.join(ROOT_DIR, '.lighthouseci');
  if (!fs.existsSync(lhciDir)) {
    return null;
  }

  try {
    const files = fs.readdirSync(lhciDir);
    const manifestFile = files.find((f) => f.includes('manifest.json'));
    if (manifestFile) {
      const manifest = JSON.parse(fs.readFileSync(path.join(lhciDir, manifestFile), 'utf-8'));
      return manifest;
    }
    const jsonReports = files.filter((f) => f.endsWith('.json') && f.startsWith('lhr-'));
    if (jsonReports.length > 0) {
      // Return the most recent report summary
      const latest = jsonReports.sort().reverse()[0];
      const data = JSON.parse(fs.readFileSync(path.join(lhciDir, latest), 'utf-8'));
      return {
        fetchTime: data.fetchTime,
        scores: {
          performance: Math.round((data.categories?.performance?.score || 0) * 100),
          accessibility: Math.round((data.categories?.accessibility?.score || 0) * 100),
          bestPractices: Math.round((data.categories?.['best-practices']?.score || 0) * 100),
          seo: Math.round((data.categories?.seo?.score || 0) * 100),
        },
        audits: {
          lcp: data.audits?.['largest-contentful-paint']?.displayValue,
          cls: data.audits?.['cumulative-layout-shift']?.displayValue,
          tbt: data.audits?.['total-blocking-time']?.displayValue,
          speedIndex: data.audits?.['speed-index']?.displayValue,
        },
      };
    }
  } catch (err) {
    console.warn('⚠️ Could not parse Lighthouse report:', err.message);
  }
  return null;
}

// Fallback heuristic report generator when GEMINI_API_KEY is not available
function generateHeuristicReport(telemetry, lhciReport) {
  const dateStr = new Date().toISOString().split('T')[0];
  const summary = telemetry.summary;
  const sites = telemetry.sites.filter((s) => s.status !== 'SKIPPED');

  const avgLatency = summary.averageLatencyMs;
  const ttfbAvg = Math.round(
    sites.reduce((acc, s) => acc + (s.ttfbMs || 0), 0) / (sites.length || 1)
  );

  return `# ⚡ Antigravity Engine: Telemetry & UX Audit Report
**Date:** ${dateStr}  
**System Status:** ${telemetry.systemStatus === 'OPERATIONAL' ? '🟢 OPERATIONAL' : '🟡 ' + telemetry.systemStatus}  
**Monitored Flagships:** ${summary.activeAudited} active (${summary.passed} healthy, ${summary.failed} degraded)  
**Average Roundtrip Latency:** ${avgLatency}ms | **Edge TTFB:** ~${ttfbAvg}ms  

---

## 📊 Telemetry Overview
${sites
  .map(
    (s) =>
      `- **${s.name}** (\`${s.url}\`)
  - Status: \`${s.status}\` (HTTP ${s.httpStatus})
  - TTFB: \`${s.ttfbMs}ms\` | Full DOM Latency: \`${s.latencyMs}ms\`
  - Landmarks: ${s.landmarksVerified.map((l) => `${l.selector} (${l.exists ? '✓' : '✗'})`).join(', ')}
  - Console Errors: ${s.consoleErrors.length === 0 ? '0 clean' : s.consoleErrors.join('; ')}`
  )
  .join('\n\n')}

${
  lhciReport
    ? `\n## 🏆 Lighthouse CI Audit Scores
- **Performance:** ${lhciReport.scores?.performance ?? 'N/A'}/100
- **Accessibility:** ${lhciReport.scores?.accessibility ?? 'N/A'}/100
- **Best Practices:** ${lhciReport.scores?.bestPractices ?? 'N/A'}/100
- **SEO:** ${lhciReport.scores?.seo ?? 'N/A'}/100
`
    : ''
}

---

## 🎯 3 High-Impact Actionable Recommendations (Heuristic Analysis)

### 1. 🚀 Optimize Client Asset Bundles & Lazy Hydration
- **Observation:** Edge TTFB is exceptionally fast (~${ttfbAvg}ms on Vercel Edge), but total DOM latency averages ${avgLatency}ms.
- **Action:** Ensure the 4 iframe sandboxes in \`DynamicShowroom.tsx\` are initialized with \`loading="lazy"\` and postpone rendering until intersecting the viewport.
- **Code Optimization:**
  \`\`\`tsx
  <iframe
    loading="lazy"
    src={clientUrl}
    title={title}
    className="w-full h-full border-0 pointer-events-auto"
  />
  \`\`\`

### 2. ⚡ Preconnect to External Asset CDNs & Critical Fonts
- **Observation:** External fonts and dynamic scripts contribute to main-thread blocking time during initial load.
- **Action:** Ensure preconnect hints for Google Fonts and external resources are declared in \`index.html\`.
- **Snippet:**
  \`\`\`html
  <link rel="preconnect" href="https://fonts.googleapis.com" crossorigin>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  \`\`\`

### 3. 🌐 Leverage Edge Geo-Context for Hyperlocal Conversion
- **Observation:** \`api/geo-context.ts\` is now active on Vercel Serverless/Edge.
- **Action:** Bind localized meta tags and client-facing service badges to geo headers (\`x-vercel-ip-city\`, \`x-vercel-ip-country\`) so local search queries ("Top Web Architect London", "Frontend Engineer NYC") automatically index with targeted local schema markup.

---
> 💡 *Note: Set \`GEMINI_API_KEY\` in your environment or GitHub Secrets to enable deep generative reasoning via Gemini.*
`;
}

async function generateAIReport(telemetry, lhciReport) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.log('ℹ️ No GEMINI_API_KEY found. Generating rule-based telemetry audit report...');
    return generateHeuristicReport(telemetry, lhciReport);
  }

  console.log('🧠 Synthesizing Telemetry & Lighthouse data with Gemini API...');
  const client = new GoogleGenAI({ apiKey });

  const prompt = `You are the lead performance architect and SEO strategist for Mahad Waqar's flagship portfolio (Vite + React + Tailwind + Framer Motion + Vercel Edge).
Analyze the following live telemetry and Lighthouse CI data:

=== QA TELEMETRY ===
${JSON.stringify(telemetry, null, 2)}

=== LIGHTHOUSE AUDIT REPORT ===
${lhciReport ? JSON.stringify(lhciReport, null, 2) : 'No Lighthouse CI run detected; audit based on live network latency and DOM telemetry.'}

TASK:
Generate a structured, professional markdown report titled "Antigravity Telemetry & AI Audit Report" that includes:
1. Executive Health Assessment (System Status, Latency Analysis, Landmark Stability).
2. Exactly 3 High-Impact, Actionable SEO and Performance Recommendations with precise code or configuration snippets. Focus on real bottlenecks (e.g. Edge TTFB vs DOM latency, script chunking, iframe lazy-loading, Local SEO geo-context, or font preloading).
3. Assurance that client iframe showcases and 3D tilt monoliths maintain zero degradation.

Keep the tone sharp, senior-engineer level, and directly applicable.`;

  const modelsToTry = [process.env.GEMINI_MODEL || 'gemini-2.5-flash', 'gemini-3.8-flash'];
  let aiText = null;

  for (const model of modelsToTry) {
    try {
      console.log(`📡 Prompting model: ${model}...`);
      const response = await client.models.generateContent({
        model,
        contents: prompt,
      });
      aiText = response.text;
      if (aiText) break;
    } catch (err) {
      console.warn(`⚠️ Error calling model ${model}:`, err.message);
    }
  }

  if (!aiText) {
    console.warn('⚠️ Gemini generation failed or returned empty. Falling back to heuristic report.');
    return generateHeuristicReport(telemetry, lhciReport);
  }

  return aiText;
}

async function createGitHubIssueIfConfigured(reportContent) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;

  if (!token || !repo) {
    console.log('ℹ️ GitHub Issue filing skipped (GITHUB_TOKEN or GITHUB_REPOSITORY not set).');
    return;
  }

  console.log(`📬 Posting weekly recommendations to GitHub Issues for ${repo}...`);
  try {
    const today = new Date().toISOString().split('T')[0];
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'Antigravity-Engine-Automation',
      },
      body: JSON.stringify({
        title: `⚡ Weekly AI SEO & UX Recommendations [${today}]`,
        body: reportContent,
        labels: ['telemetry', 'performance', 'seo', 'automated-audit'],
      }),
    });

    if (res.ok) {
      const data = await res.json();
      console.log(`✅ GitHub Issue successfully opened: ${data.html_url}`);
    } else {
      const errText = await res.text();
      console.warn(`⚠️ GitHub Issue creation returned status ${res.status}:`, errText);
    }
  } catch (err) {
    console.warn('⚠️ Could not open GitHub Issue:', err.message);
  }
}

async function main() {
  console.log('🚀 Starting Antigravity AI Telemetry & SEO Analysis...');

  const telemetryPath = path.join(ROOT_DIR, 'public', 'qa-telemetry.json');
  if (!fs.existsSync(telemetryPath)) {
    console.error(`❌ Telemetry file missing: ${telemetryPath}. Run 'node scripts/run-qa.mjs' first.`);
    process.exit(1);
  }

  const telemetryData = JSON.parse(fs.readFileSync(telemetryPath, 'utf-8'));
  const lhciReport = getLatestLighthouseReport();

  const reportMarkdown = await generateAIReport(telemetryData, lhciReport);

  const reportPath = path.join(ROOT_DIR, 'TELEMETRY_REPORT.md');
  fs.writeFileSync(reportPath, reportMarkdown.trim() + '\n', 'utf-8');
  console.log(`✅ Telemetry & AI recommendations written to: ${reportPath}`);

  await createGitHubIssueIfConfigured(reportMarkdown);
  console.log('✨ Analysis cycle complete.\n');
}

main().catch((err) => {
  console.error('Fatal error during analysis:', err);
  process.exit(1);
});
