#!/usr/bin/env node
/**
 * Update language selector links in all README files to include all 22 languages.
 */

import fs from 'node:fs';
import path from 'node:path';

const rootDir = '/Users/ankanbayen/Documents/veronica code/veronica-code';

const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'zh-CN', name: 'Simplified Chinese', native: '简体中文' },
  { code: 'zh-TW', name: 'Traditional Chinese', native: '繁體中文' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'da', name: 'Danish', native: 'Dansk' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'bs', name: 'Bosnian', native: 'Bosanski' },
  { code: 'ar', name: 'Arabic', native: 'العربية' },
  { code: 'no', name: 'Norwegian', native: 'Norsk' },
  { code: 'pt-BR', name: 'Portuguese (Brazil)', native: 'Português (Brasil)' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'el', name: 'Greek', native: 'Ελληνικά' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
];

// Generate language links for the top of the file (compact version)
function generateTopLangLinks(currentCode) {
  return LANGUAGES.map(l => {
    const href = l.code === 'en' ? 'README.md' : `README.${l.code}.md`;
    return `<a href="${href}">${l.native}</a>`;
  }).join(' · ');
}

// Generate language links for inside the file (full version with current language bolded)
function generateFullLangLinks(currentCode) {
  return LANGUAGES.map(l => {
    const href = l.code === 'en' ? 'README.md' : `README.${l.code}.md`;
    if (l.code === currentCode) {
      return `<b>${l.native}</b>`;
    }
    return `<a href="${href}">${l.native}</a>`;
  }).join(' · ');
}

function updateReadme(filePath, langCode) {
  let content = fs.readFileSync(filePath, 'utf8');
  
  // Update the top language selector (first <p align="center"> with language links)
  const topLinks = generateTopLangLinks(langCode);
  content = content.replace(
    /<p align="center">\s*<a href="README\.md">English<\/a> ·\s*<a href="README\.zh-CN\.md">简体中文<\/a> ·\s*<a href="README\.pt-BR\.md">Português \(Brasil\)<\/a> ·\s*<a href="README\.bn\.md">বাংলা<\/a>\s*<\/p>/,
    `<p align="center">\n  ${topLinks}\n</p>`
  );
  
  // Also handle the variant in translations (with bold current language)
  const fullLinks = generateFullLangLinks(langCode);
  content = content.replace(
    /<p align="center">\s*<b>[^<]+<\/b> · <a href="README\.md">English<\/a>\s*<\/p>/,
    `<p align="center">\n  ${fullLinks}\n</p>`
  );
  
  // Handle the variant with "其他语言" etc.
  content = content.replace(
    /<p align="center">\s*<b>[^<]+<\/b> · <a href="README\.md">English<\/a> ·\s*<a href="README\.zh-CN\.md">简体中文<\/a> ·\s*<a href="README\.pt-BR\.md">Português \(Brasil\)<\/a> ·\s*<a href="README\.bn\.md">বাংলা<\/a>\s*<\/p>/,
    `<p align="center">\n  ${fullLinks}\n</p>`
  );

  // Handle "Also available in" line in English README
  content = content.replace(
    /Also available in: <a href="README\.zh-CN\.md">简体中文<\/a> ·\s*<a href="README\.pt-BR\.md">Português \(Brasil\)<\/a> ·\s*<a href="README\.bn\.md">বাংলা<\/a>/,
    `Also available in: ${LANGUAGES.filter(l => l.code !== 'en').map(l => `<a href="${l.code === 'en' ? 'README.md' : `README.${l.code}.md`}">${l.native}</a>`).join(' · ')}`
  );
  
  // Handle "其他语言" line in zh-CN
  content = content.replace(
    /其他语言：<a href="README\.pt-BR\.md">Português \(Brasil\)<\/a> ·\s*<a href="README\.bn\.md">বাংলা<\/a>/,
    `其他语言：${LANGUAGES.filter(l => l.code !== 'zh-CN' && l.code !== 'en').map(l => `<a href="${l.code === 'en' ? 'README.md' : `README.${l.code}.md`}">${l.native}</a>`).join(' · ')}`
  );
  
  // Handle "Também disponível em" line in pt-BR
  content = content.replace(
    /Também disponível em: <a href="README\.zh-CN\.md">简体中文<\/a> ·\s*<a href="README\.bn\.md">বাংলা<\/a>/,
    `Também disponível em: ${LANGUAGES.filter(l => l.code !== 'pt-BR' && l.code !== 'en').map(l => `<a href="${l.code === 'en' ? 'README.md' : `README.${l.code}.md`}">${l.native}</a>`).join(' · ')}`
  );
  
  // Handle "অন্যান্য ভাষা" line in bn
  content = content.replace(
    /অন্যান্য ভাষা: <a href="README\.zh-CN\.md">简体中文<\/a> ·\s*<a href="README\.pt-BR\.md">Português \(Brasil\)<\/a>/,
    `অন্যান্য ভাষা: ${LANGUAGES.filter(l => l.code !== 'bn' && l.code !== 'en').map(l => `<a href="${l.code === 'en' ? 'README.md' : `README.${l.code}.md`}">${l.native}</a>`).join(' · ')}`
  );
  
  // Handle the "other languages" note line in generated files ("> 其他语言：...")
  const otherLangsNote = LANGUAGES.filter(l => l.code !== langCode && l.code !== 'en').map(l => `<a href="${l.code === 'en' ? 'README.md' : `README.${l.code}.md`}">${l.native}</a>`).join(' · ');
  content = content.replace(
    /> 其他语言：[^<]*<\/a>/,
    `> 其他语言：${otherLangsNote}`
  );
  content = content.replace(
    /> Also available in: [^<]*<\/a>/,
    `> Also available in: ${otherLangsNote}`
  );
  content = content.replace(
    /> Também disponível em: [^<]*<\/a>/,
    `> Também disponível em: ${otherLangsNote}`
  );
  content = content.replace(
    /> অন্যান্য ভাষা: [^<]*<\/a>/,
    `> অন্যান্য ভাষা: ${otherLangsNote}`
  );

  fs.writeFileSync(filePath, content, 'utf8');
  console.log(`Updated ${path.basename(filePath)}`);
}

// Update all README files
const files = fs.readdirSync(rootDir).filter(f => f.startsWith('README.') && f.endsWith('.md'));
for (const file of files) {
  const langCode = file.replace('README.', '').replace('.md', '');
  updateReadme(path.join(rootDir, file), langCode);
}

// Also update main README.md
updateReadme(path.join(rootDir, 'README.md'), 'en');

console.log('Done!');