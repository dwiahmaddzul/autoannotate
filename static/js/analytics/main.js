// Entry point for the analytics page.
// 1. Wires the "Open Editor" link href.
// 2. Loads project metadata + analytics in parallel, then renders the page.
// 3. Hooks click listeners for the on-demand brightness/duplicate scan buttons
//    (these used to use inline `onclick=` attributes which don't see exports
//    from ES modules — listeners belong here in a module entry point).

import { projectId, escHtml } from './utils.js';
import { fetchProjectInfo, fetchAnalytics } from './api.js';
import { renderAnalytics } from './render-overview.js';
import { loadBrightness, loadDuplicates } from './render-ondemand.js';

document.getElementById('editor-link').href = `/project/${projectId}`;

document.getElementById('btn-brightness').addEventListener('click', loadBrightness);
document.getElementById('btn-dup').addEventListener('click', loadDuplicates);

async function loadAnalytics() {
  try {
    const [proj, s] = await Promise.all([fetchProjectInfo(), fetchAnalytics()]);

    document.title = `Analytics — ${proj.name} — AutoAnnotate`;
    document.getElementById('topbar-title').innerHTML = `${escHtml(proj.name)} <span>— Analytics</span>`;

    if (s.empty) {
      document.getElementById('loading').innerHTML = `
        <div style="font-size:48px;margin-bottom:16px;">📊</div>
        <div style="font-size:16px;font-weight:600;color:var(--text);margin-bottom:8px;">No annotations yet</div>
        <div style="color:var(--text-muted);margin-bottom:24px;">Upload images and annotate them to see analytics.</div>
        <a class="btn btn-primary" href="/project/${projectId}">Open Editor</a>
      `;
      return;
    }

    renderAnalytics(s);
    document.getElementById('loading').style.display = 'none';
    document.getElementById('content').style.display = 'block';

  } catch (e) {
    document.getElementById('loading').innerHTML = `
      <div style="color:var(--danger);font-size:14px;">Failed to load analytics</div>
      <div style="color:var(--text-muted);font-size:12px;margin-top:8px;">${e.message}</div>
    `;
  }
}

loadAnalytics();
