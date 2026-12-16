import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(__dirname, '..', 'index.html');

function createClassList(initialClasses = []) {
  const classes = new Set(initialClasses.filter(Boolean));
  return {
    add(...names) {
      for (const name of names) classes.add(name);
    },
    remove(...names) {
      for (const name of names) classes.delete(name);
    },
    toggle(name, force) {
      if (force === true) {
        classes.add(name);
        return true;
      }
      if (force === false) {
        classes.delete(name);
        return false;
      }
      if (classes.has(name)) {
        classes.delete(name);
        return false;
      }
      classes.add(name);
      return true;
    },
    contains(name) {
      return classes.has(name);
    },
    toString() {
      return Array.from(classes).join(' ');
    },
  };
}

function parseStyleRules(html) {
  const rules = [];
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let styleMatch;
  while ((styleMatch = styleRegex.exec(html)) !== null) {
    const css = styleMatch[1];
    const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
    let ruleMatch;
    while ((ruleMatch = ruleRegex.exec(css)) !== null) {
      const selectors = ruleMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
      const declarations = {};
      for (const decl of ruleMatch[2].split(';')) {
        const [prop, ...rest] = decl.split(':');
        if (!prop || rest.length === 0) continue;
        declarations[prop.trim().toLowerCase()] = rest.join(':').trim();
      }
      for (const selector of selectors) {
        rules.push({ selector, declarations });
      }
    }
  }
  return rules;
}

function selectorMatches(selector, element) {
  const idClassMatch = selector.match(/^#([A-Za-z0-9_-]+)(?:\.([A-Za-z0-9_-]+))?$/);
  if (!idClassMatch) return false;
  const [, id, className] = idClassMatch;
  if (element.id !== id) return false;
  if (className && !element.classList.contains(className)) return false;
  return true;
}

function loadPage(html) {
  const elementsById = new Map();
  const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
  let tagMatch;
  while ((tagMatch = tagRegex.exec(html)) !== null) {
    const tagName = tagMatch[1].toUpperCase();
    const attrs = tagMatch[2];
    const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
    if (!idMatch) continue;
    const classMatch = attrs.match(/\bclass\s*=\s*["']([^"']+)["']/i);
    const initialClasses = classMatch ? classMatch[1].split(/\s+/) : [];
    const listeners = new Map();
    const element = {
      tagName,
      id: idMatch[1],
      classList: createClassList(initialClasses),
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        const handlers = listeners.get('click') || [];
        for (const handler of handlers) {
          handler.call(element, { type: 'click', target: element, currentTarget: element });
        }
      },
    };
    elementsById.set(element.id, element);
  }

  const styleRules = parseStyleRules(html);
  const consoleErrors = [];
  const runtimeErrors = [];

  const document = {
    getElementById(id) {
      return elementsById.get(id) ?? null;
    },
  };

  const sandboxConsole = {
    log() {},
    info() {},
    warn() {},
    error(...args) {
      consoleErrors.push(args.map(String).join(' '));
    },
  };

  const context = vm.createContext({
    document,
    console: sandboxConsole,
  });
  context.window = context;

  const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch;
  while ((scriptMatch = scriptRegex.exec(html)) !== null) {
    try {
      vm.runInContext(scriptMatch[1], context, { filename: 'index.html' });
    } catch (err) {
      runtimeErrors.push(err);
    }
  }

  function getComputedDisplay(element) {
    let display = 'block';
    for (const rule of styleRules) {
      if (selectorMatches(rule.selector, element) && rule.declarations.display) {
        display = rule.declarations.display;
      }
    }
    return display;
  }

  return {
    document,
    consoleErrors,
    runtimeErrors,
    getComputedDisplay,
  };
}

test('clicking the contact button opens the contact form with zero errors', () => {
  const html = fs.readFileSync(indexPath, 'utf8');
  const { document, consoleErrors, runtimeErrors, getComputedDisplay } = loadPage(html);

  assert.equal(runtimeErrors.length, 0, `Expected 0 runtime errors on load, got: ${runtimeErrors.map((e) => e.message).join('; ')}`);
  assert.equal(consoleErrors.length, 0, `Expected 0 console errors on load, got: ${consoleErrors.join('; ')}`);

  const contactBtn = document.getElementById('contact-btn');
  const contactForm = document.getElementById('contact-form');
  assert.ok(contactBtn, 'Expected #contact-btn to exist');
  assert.ok(contactForm, 'Expected #contact-form to exist');

  // Initially hidden
  assert.equal(contactForm.classList.contains('open'), false, 'Expected #contact-form not to have class "open" initially');
  assert.equal(getComputedDisplay(contactForm), 'none', 'Expected #contact-form to be hidden initially');

  // Click the contact button once
  contactBtn.click();

  assert.equal(runtimeErrors.length, 0, 'Expected 0 runtime errors after click');
  assert.equal(consoleErrors.length, 0, 'Expected 0 console errors after click');
  assert.equal(contactForm.classList.contains('open'), true, 'Expected #contact-form to have class "open" after clicking #contact-btn');
  assert.equal(getComputedDisplay(contactForm), 'block', 'Expected #contact-form to be visible (display: block) after clicking #contact-btn');
});
