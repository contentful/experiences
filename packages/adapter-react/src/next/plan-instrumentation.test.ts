import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';

import { expect, it } from 'vitest';

import { resolveExperience } from '@contentful/experiences-sdk-core';

import { ServerExperienceRenderer } from '../server-renderer.js';
import { minimalSourceMap } from '../test-fixtures/source-map.js';
import type { Config } from '../types.js';
import applyInstrumentation from './instrumentation-loader.js';
import { planInstrumentation, type InstrumentationPlan } from './plan-instrumentation.js';

it('instruments components from a workspace package registry reached through re-exports', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'experiences-instrumentation-')));
  const path = (file: string) => join(root, file);
  function write(file: string, text: string) {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), text);
  }
  try {
    write(
      'app/experience-config.ts',
      `
      import { experienceComponents } from '@test/shared';
      export const experienceConfig = { components: experienceComponents };
    `
    );
    write('shared/package.json', '{"name":"@test/shared","exports":{".":"./src/index.ts"}}');
    write('shared/src/index.ts', "export { experienceComponents } from './registrations';");
    write(
      'shared/src/registrations.ts',
      `
      import { Metric, Stack } from './components';
      const componentMap = { metric: Metric, stack: Stack };
      export const experienceComponents = componentMap as Components;
    `
    );
    write(
      'shared/src/components/index.ts',
      `
      export { Metric } from './Metric';
      export { default as Stack } from './Stack';
    `
    );
    write(
      'shared/src/components/Metric.tsx',
      `
      'use client';
      export const Metric = ({ value }) => <div><h2>{value}</h2></div>;
    `
    );
    write(
      'shared/src/components/Stack.tsx',
      `
      export default function Stack({ children }) { return <section>{children}</section>; }
    `
    );
    mkdirSync(path('node_modules/@test'), { recursive: true });
    symlinkSync(path('shared'), path('node_modules/@test/shared'), 'dir');

    const plans = planInstrumentation(path('app/experience-config.ts'), {
      inspection: true,
      tracking: false,
    });
    function apply(file: string): string {
      const resourcePath = path(file);
      const plan = plans.get(resourcePath);
      if (!plan) throw new Error('No instrumentation planned for ' + file);
      return applyPlan(resourcePath, plan);
    }

    expect(apply('shared/src/components/Metric.tsx')).toMatch(
      /<div \{\.\.\.[^}]+\}><h2 \{\.\.\.[^}]+\}>\{value\}<\/h2><\/div>/
    );
    expect(apply('shared/src/components/Stack.tsx')).toMatch(
      /<section(?: \{\.\.\.[^}]+\}){2}>\{children\}<\/section>/
    );
    expect(apply('app/experience-config.ts')).toContain('components: experienceComponents');
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

it('stamps each reachable JSX return and leaves null and nested returns alone', () => {
  withSources(
    {
      'experience-config.ts': `
      import { Columns } from './Columns';
      export const experienceConfig = { components: { columns: Columns } };
    `,
      'Columns.tsx': `
      export function Columns({ children }) {
        function nested() { return <aside>{children}</aside>; }
        if (!children) return null;
        if (!Array.isArray(children)) {
          return <div>{children}</div>;
        }
        return Array.isArray(children) ? <section>{children.map(nested)}</section> : null;
        return <article />;
      }
    `,
    },
    (apply) => {
      const source = apply('Columns.tsx');
      expect(source).toMatch(/<div(?: \{\.\.\.[^}]+\}){2}>\{children\}<\/div>/);
      expect(source).toMatch(/<section \{\.\.\.[^}]+\}>\{children\.map\(nested\)\}<\/section>/);
      expect(source).toContain('return null;');
      expect(source).toContain('<aside>{children}</aside>');
      expect(source).toContain('<article />');
    }
  );
});

it('renders borrowed and standalone root markers through the same local component', async () => {
  const { config, Section } = withSources(
    {
      'experience-config.ts': `
        import { Hero } from './Hero';
        import { Section } from './Section';
        export const experienceConfig = { components: { hero: Hero, section: Section } };
      `,
      'Hero.tsx': `
        import { Section } from './Section';
        export function Hero({ title }) { return <Section><h1>{title}</h1></Section>; }
      `,
      'Section.tsx': 'export const Section = ({ children }) => <section>{children}</section>;',
    },
    (apply) => {
      const section = evaluateFixture(apply('Section.tsx'), {});
      const hero = evaluateFixture(apply('Hero.tsx'), { './Section': section });
      const configModule = evaluateFixture(apply('experience-config.ts'), {
        './Section': section,
        './Hero': hero,
      });
      return {
        config: configModule.experienceConfig as Config,
        Section: section.Section as ComponentType<{ children?: ReactNode }>,
      };
    }
  );

  const sourceMap = {
    ...minimalSourceMap(),
    nodes: { 'hero-node': {}, 'section-node': {} },
  };
  const ref = (id: string) => ({
    sys: {
      type: 'ResourceLink',
      linkType: 'Contentful:Component',
      urn: 'urn/components/' + id,
    } as const,
  });
  const plan = await resolveExperience(
    {
      nodes: [
        { id: 'hero-node', component: ref('hero'), contentProperties: { title: 'Hero' } },
        {
          id: 'section-node',
          component: ref('section'),
          contentProperties: { children: 'Section' },
        },
      ],
    },
    config,
    { sourceMap }
  );
  const html = renderToStaticMarkup(
    createElement(
      'main',
      null,
      createElement(ServerExperienceRenderer, { experience: plan, config }),
      createElement(Section, null, 'Outside')
    )
  );
  expect(html).toContain('<section data-contentful-node-id="hero-node"><h1>Hero</h1></section>');
  expect(html).toContain(
    '<section data-contentful-node-id="section-node" data-contentful-content-property="children">Section</section>'
  );
  expect(html).toContain('<section>Outside</section>');
});

function evaluateFixture(source: string, imports: Record<string, unknown>) {
  const { outputText } = ts.transpileModule(source, {
    fileName: 'fixture.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports: Record<string, unknown> = {};
  runInNewContext(outputText, {
    exports,
    require: (id: string) => (id === 'react/jsx-runtime' ? jsxRuntime : imports[id]),
  });
  return exports;
}

it('leaves externally resolved, shadowed, mixed and cyclic root paths untouched', () => {
  withSources(
    {
      'experience-config.ts': `
      import { Cycle, Mixed, Shadowed, LinkWrapper } from './Components';
      export const experienceConfig = { components: { cycle: Cycle, mixed: Mixed, shadowed: Shadowed, link: LinkWrapper } };
    `,
      'Components.tsx': `
      import NextLink from 'next/link';
      const Shell = () => <div />;
      export const Cycle = () => <Cycle />;
      export const Mixed = ({ condition }) => condition ? <div /> : <><p /></>;
      export const Shadowed = ({ Shell }) => <Shell />;
      export const LinkWrapper = () => <NextLink href="/" />;
    `,
    },
    (apply) => {
      const source = apply('Components.tsx');
      expect(source).toContain('() => <Cycle />');
      expect(source).toContain('condition ? <div /> : <><p /></>');
      expect(source).toContain('({ Shell }) => <Shell />');
      expect(source).toContain('() => <NextLink href="/" />');
    }
  );
});

function withSources<T>(
  files: Record<string, string>,
  verify: (apply: (file: string) => string) => T
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'experiences-roots-')));
  try {
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text);
    const plans = planInstrumentation(join(root, 'experience-config.ts'), {
      inspection: true,
      tracking: false,
    });
    return verify((file) => applyPlan(join(root, file), plans.get(join(root, file))));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

function applyPlan(resourcePath: string, plan: InstrumentationPlan | undefined) {
  const original = readFileSync(resourcePath, 'utf8');
  if (!plan) return original;
  let output = '';
  applyInstrumentation.call(
    {
      resourcePath,
      getOptions: () => plan,
      callback: (error, source) => {
        if (error) throw error;
        output = source;
      },
    },
    original
  );
  return output;
}

it('uses the prop binding in each branch and ignores a shadowing local binding', () => {
  withSources(
    {
      'experience-config.ts': `
      import { Panel } from './Panel';
      export const experienceConfig = { components: { panel: Panel } };
    `,
      'Panel.tsx': `
      export function Panel({ title, fallback }) {
        if (fallback) {
          const title = 'local';
          return <h1>{title}</h1>;
        }
        return <h2>{title}</h2>;
      }
    `,
    },
    (apply) => {
      const source = apply('Panel.tsx');
      expect(source).toMatch(/<h1 \{\.\.\.[^}]+\}>\{title\}<\/h1>/);
      expect(source).toMatch(/<h2(?: \{\.\.\.[^}]+\}){2}>\{title\}<\/h2>/);
    }
  );
});

it('drops unreachable returns after exhaustive switches and overriding finally blocks', () => {
  withSources(
    {
      'experience-config.ts': `
      import { Switch, Finally } from './Panels';
      export const experienceConfig = { components: { switch: Switch, finally: Finally } };
    `,
      'Panels.tsx': `
      export function Switch({ own }) {
        switch (own) {
          case true: return <div />;
          default: return <aside />;
        }
        return <></>;
      }
      export function Finally() {
        try { return <></>; } finally { return <main />; }
      }
    `,
    },
    (apply) => {
      const source = apply('Panels.tsx');
      expect(source).toMatch(/<div \{\.\.\.[^}]+\} \/>/);
      expect(source).toMatch(/<aside \{\.\.\.[^}]+\} \/>/);
      expect(source).toMatch(/<main \{\.\.\.[^}]+\} \/>/);
    }
  );
});

it('does not forward into a function binding that is reassigned', () => {
  withSources(
    {
      'experience-config.ts': `
      import { Hero } from './Hero';
      export const experienceConfig = { components: { hero: Hero } };
    `,
      'Hero.jsx': `
      import Link from 'next/link';
      function Shell({children}) { return <section>{children}</section>; }
      Shell = Link;
      export const Hero = ({ children }) => <Shell href="/">{children}</Shell>;
    `,
    },
    (apply) => {
      expect(apply('Hero.jsx')).toContain('<Shell href="/">{children}</Shell>');
    }
  );
});
