// Text and links for a GitHub issue. The headings mirror the templates in
// .github/ISSUE_TEMPLATE, so they are English in every UI language.

const NEW_ISSUE_URL = 'https://github.com/Elektr0Vodka/RTFM-EV/issues/new';

export type ReportCategory = 'bug' | 'feature' | 'question';

export const REPORT_CATEGORIES: ReportCategory[] = ['bug', 'feature', 'question'];

// No labels in the URL: GitHub answers 404 to someone who may not label. The
// templates set the labels themselves.
const TEMPLATES: Record<ReportCategory, string | null> = {
  bug: 'bug_report.md',
  feature: 'feature_request.md',
  question: null,
};

const CATEGORY_NAMES: Record<ReportCategory, string> = {
  bug: 'Bug',
  feature: 'Feature request',
  question: 'Question / other',
};

/** The new-issue link. Only the template and the short title go into the URL. */
export function issueUrl(category: ReportCategory, title: string): string {
  const params = new URLSearchParams();
  const template = TEMPLATES[category];
  if (template) params.set('template', template);
  if (title.trim()) params.set('title', title.trim());
  const query = params.toString();
  return query ? `${NEW_ISSUE_URL}?${query}` : NEW_ISSUE_URL;
}

/**
 * The page a URL hash points at, without anything that identifies a chat or a
 * place: only the first part, plus the section for Settings.
 */
export function pageName(hash: string): string {
  const [first, second] = hash.replace(/^#/, '').split(/[/?]/);
  if (!/^[a-z-]+$/.test(first)) return 'home';
  return first === 'settings' && /^[a-z-]+$/.test(second ?? '') ? `${first}/${second}` : first;
}

export function reportText({
  category,
  title,
  description,
  browser,
  page,
  diagnostics,
}: {
  category: ReportCategory;
  title: string;
  description: string;
  browser: string;
  page: string;
  diagnostics: string | null;
}): string {
  const block = diagnostics ? `\`\`\`text\n${diagnostics}\n\`\`\`` : null;
  const head = [`**Category:** ${CATEGORY_NAMES[category]}`];
  if (title.trim()) head.push(`**Title:** ${title.trim()}`);
  const sections = [head.join('\n')];

  if (category === 'bug') {
    sections.push(`## 📝 Problem Description\n${description}`);
    sections.push(
      `## 💻 Environment Information\n- **Browser / Version:** ${browser}\n- **Page:** ${page}`
    );
    if (block) sections.push(`## 📸 Screenshots / Debug Logs\n${block}`);
  } else if (category === 'feature') {
    sections.push(`## 💡 What would you like to see?\n${description}`);
    if (block) sections.push(`## 📋 Additional context\n${block}`);
  } else {
    sections.push(description);
    if (block) sections.push(`## Diagnostics\n${block}`);
  }
  return sections.join('\n\n');
}
