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

import type { ImportBinding } from '../../../../../lib/instrumentation/source-graph.js';
import { ServerExperienceRenderer } from '../../server-renderer.js';
import { minimalSourceMap } from '../../test-fixtures/source-map.js';
import type { Config } from '../../types.js';
import {
  applySourceEdits,
  type SourceEditPlan,
} from '../../../../../lib/instrumentation/source-edits.js';
import type { ContentfulInstrumentationOptions } from '../../next.js';
import { resolveDomTargets } from './external-root.js';
import { planInstrumentation } from './plan-instrumentation.js';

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

    const { plans } = planInstrumentation(path('app/experience-config.ts'));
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
      const source = apply('Section.tsx');
      expect(source).not.toContain('mergeContentfulProps');
      const section = evaluateFixture(source, {});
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

it('preserves the owning instance and prop names through automatic local roots', async () => {
  const { config, Box } = withSources(
    {
      'experience-config.ts': `
        import { Box, Panel, Relay, Derived, Shadowed, Reassigned, Destructured, Redeclared, RewrittenByChild, Spread } from './Components';
        export const experienceConfig = { components: { Box, Panel, Relay, Derived, Shadowed, Reassigned, Destructured, Redeclared, RewrittenByChild, Spread } };
      `,
      'Components.tsx': `
        export const Box = ({ title, actions }) => <section><h2>{title}</h2><nav>{actions}</nav></section>;
        export const Panel = ({ heading: label, controls }) => <Box title={label} actions={controls} />;
        export const Relay = ({ title }) => <Panel heading={title} />;
        export const Derived = ({ heading }) => <Box title={heading.toUpperCase()} />;
        export function Shadowed({ heading }) {
          if (heading) {
            const heading = 'Shadow';
            return <Box title={heading} />;
          }
          return null;
        }
        export function Reassigned({ edited }) {
          edited = 'Edited';
          return <Box title={edited} />;
        }
        export function Destructured({ heading }) {
          ({ heading } = { heading: 'Destructured' });
          return <Box title={heading} />;
        }
        export function Redeclared({ heading }) {
          var heading = 'Redeclared';
          return <Box title={heading} />;
        }
        function RewritingChild({ title }) {
          title = 'Rewritten by child';
          return <section><h2>{title}</h2></section>;
        }
        export const RewrittenByChild = ({ heading }) => <RewritingChild title={heading} />;
        export const Spread = ({ heading, options = {} }) => <Box title={heading} {...options} />;
      `,
    },
    (apply) => {
      const components = evaluateFixture(apply('Components.tsx'), {});
      return {
        config: evaluateFixture(apply('experience-config.ts'), { './Components': components })
          .experienceConfig as Config,
        Box: components.Box as ComponentType<{ title: string }>,
      };
    }
  );
  const ref = (id: string) => ({
    sys: {
      type: 'ResourceLink',
      linkType: 'Contentful:Component',
      urn: 'urn/components/' + id,
    } as const,
  });
  const payload = {
    nodes: [
      {
        id: 'panel',
        component: ref('Panel'),
        contentProperties: { heading: 'Panel' },
        slots: { controls: [] },
      },
      { id: 'box', component: ref('Box'), contentProperties: { title: 'Box' } },
      { id: 'relay', component: ref('Relay'), contentProperties: { title: 'Relay' } },
      { id: 'derived', component: ref('Derived'), contentProperties: { heading: 'Derived' } },
      { id: 'shadowed', component: ref('Shadowed'), contentProperties: { heading: 'Authored' } },
      { id: 'reassigned', component: ref('Reassigned'), contentProperties: { edited: 'Authored' } },
      {
        id: 'destructured',
        component: ref('Destructured'),
        contentProperties: { heading: 'Authored' },
      },
      {
        id: 'redeclared',
        component: ref('Redeclared'),
        contentProperties: { heading: 'Authored' },
      },
      {
        id: 'rewritten',
        component: ref('RewrittenByChild'),
        contentProperties: { heading: 'Authored' },
      },
      { id: 'spread', component: ref('Spread'), contentProperties: { heading: 'Spread' } },
      { id: 'unmapped', component: ref('Panel'), contentProperties: { heading: 'Unmapped' } },
    ],
  };
  const plan = await resolveExperience(payload, config, {
    sourceMap: {
      ...minimalSourceMap(),
      nodes: Object.fromEntries(payload.nodes.slice(0, -1).map(({ id }) => [id, {}])),
    },
  });
  const html = renderToStaticMarkup(
    createElement(
      'main',
      null,
      createElement(ServerExperienceRenderer, { experience: plan, config }),
      createElement(Box, { title: 'Outside' })
    )
  );

  expect(html).toContain(
    '<section data-contentful-node-id="panel"><h2 data-contentful-content-property="heading">Panel</h2><nav data-contentful-slot="controls"></nav></section>'
  );
  expect(html).toContain(
    '<section data-contentful-node-id="box"><h2 data-contentful-content-property="title">Box</h2>'
  );
  expect(html).toContain(
    '<section data-contentful-node-id="relay"><h2 data-contentful-content-property="title">Relay</h2>'
  );
  expect(html).toContain('<section data-contentful-node-id="derived"><h2>DERIVED</h2>');
  expect(html).toContain('<section data-contentful-node-id="shadowed"><h2>Shadow</h2>');
  expect(html).toContain('<section data-contentful-node-id="reassigned"><h2>Edited</h2>');
  expect(html).toContain('<section data-contentful-node-id="destructured"><h2>Destructured</h2>');
  expect(html).toContain('<section data-contentful-node-id="redeclared"><h2>Redeclared</h2>');
  expect(html).toContain(
    '<section data-contentful-node-id="rewritten"><h2>Rewritten by child</h2>'
  );
  expect(html).toContain('<section data-contentful-node-id="spread"><h2>Spread</h2>');
  expect(html).toContain('<section><h2>Unmapped</h2>');
  expect(html).toContain('<section><h2>Outside</h2>');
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

it('leaves unresolved, shadowed, mixed and cyclic root paths untouched', () => {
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
  verify: (apply: (file: string) => string, fallbacks: ImportBinding[], plans: Set<string>) => T,
  {
    domTargets,
    styledFactories,
  }: Pick<ContentfulInstrumentationOptions, 'domTargets' | 'styledFactories'> = {}
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'experiences-roots-')));
  try {
    for (const [file, text] of Object.entries(files)) {
      const target = join(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    const { plans, fallbacks } = planInstrumentation(
      join(root, 'experience-config.ts'),
      undefined,
      resolveDomTargets(domTargets),
      styledFactories
    );
    return verify(
      (file) => applyPlan(join(root, file), plans.get(join(root, file))),
      fallbacks,
      new Set([...plans.keys()].map((file) => file.slice(root.length + 1)))
    );
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

function applyPlan(resourcePath: string, plan: SourceEditPlan | undefined) {
  const original = readFileSync(resourcePath, 'utf8');
  if (!plan) return original;
  const result = applySourceEdits(original, resourcePath, plan);
  if (!result) throw new Error('Source changed after planning ' + resourcePath);
  return result.source;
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

it('forwards only root markers to styled intrinsic roots from configured factories', () => {
  const definitions = `
    import { styled as muiStyled } from '@mui/material/styles';
    export const MuiBox = muiStyled('main', { shouldForwardProp: (name) => name !== 'variant' })({});
  `;
  const unsupported = `
    import styled from '@emotion/styled';
    const make = () => () => null;
    const Local = make('div')({});
    const Builder = styled('div');
    const Wrapped = styled(Local)({});
    const createShadow = () => {
      const styled = make;
      return styled('div')({});
    };
    const Dynamic = createShadow();
    const Known = styled('div')({});
    export const Unknown = () => <Local />;
    export const BuilderOnly = () => <Builder />;
    export const NonIntrinsic = () => <Wrapped />;
    export const Shadowed = ({ Known }) => <Known />;
    export const DynamicRoot = () => <Dynamic />;
    export const Polymorphic = ({ as }) => <Known as={as} />;
    export const OpaqueSpread = ({ props }) => <Known {...props} />;
  `;
  withSources(
    {
      'experience-config.ts': `
        import { SameFile, Imported, Template } from './Wrappers';
        import { Unknown, BuilderOnly, NonIntrinsic, Shadowed, DynamicRoot, Polymorphic, OpaqueSpread } from './Unsupported';
        import { MuiBox } from './Definitions';
        export const experienceConfig = { components: {
          SameFile, Imported, Template, Unknown, BuilderOnly, NonIntrinsic, Shadowed, DynamicRoot, Polymorphic, OpaqueSpread,
          direct: MuiBox,
        } };
      `,
      'Wrappers.tsx': `
        import emotionStyled from '@emotion/styled';
        import { styled as sc } from 'styled-components';
        import { BoxAlias as ImportedBox } from './barrel';
        const styledAlias = emotionStyled;
        const Box = styledAlias('div')({});
        const Panel = sc.section.withConfig({ shouldForwardProp: () => true })\`display: block;\`;
        export const SameFile = ({ title, actions }) => <Box><h2>{title}</h2>{actions}</Box>;
        export const Imported = ({ title }) => <ImportedBox>{title}</ImportedBox>;
        export const Template = ({ title }) => <Panel as="nav">{title}</Panel>;
      `,
      'Definitions.tsx': definitions,
      'Unsupported.tsx': unsupported,
      'barrel.ts': "export { MuiBox as BoxAlias } from './Definitions';",
      'node_modules/@emotion/styled/index.js': 'export default () => () => null;',
      'node_modules/styled-components/index.js': 'export const styled = () => null;',
      'node_modules/@mui/material/styles/index.js': 'export const styled = () => () => null;',
    },
    (apply, fallbacks) => {
      const source = apply('Wrappers.tsx');
      expect(source).toContain(
        '<Box {...contentfulHtmlAttributes?.root}><h2>{title}</h2>{actions}</Box>'
      );
      expect(source).toContain(
        '<ImportedBox {...contentfulHtmlAttributes?.root}>{title}</ImportedBox>'
      );
      expect(source).toContain(
        '<Panel as="nav" {...contentfulHtmlAttributes?.root}>{title}</Panel>'
      );
      expect(apply('Definitions.tsx')).toBe(definitions);
      expect(apply('Unsupported.tsx')).toBe(unsupported);
      expect(apply('experience-config.ts')).not.toContain('"id":"direct"');
      expect(fallbacks).toEqual([]);
    },
    {
      styledFactories: {
        '@emotion/styled': ['default'],
        '@mui/material/styles': ['styled'],
        'styled-components': ['styled'],
      },
    }
  );
});

it('uses only configured bare module and export names to identify styled factories', () => {
  const wrappers = `
    import { makeSurface, otherFactory } from '@test/surfaces';
    import styled from '@emotion/styled';
    const Surface = makeSurface('div')({});
    const Other = otherFactory('div')({});
    const Legacy = styled('div')({});
    export const Configured = () => <Surface />;
    export const OtherExport = () => <Other />;
    export const LegacyDefault = () => <Legacy />;
  `;
  const files = {
    'experience-config.ts': `
      import { Configured, OtherExport, LegacyDefault } from './Wrappers';
      export const experienceConfig = { components: { Configured, OtherExport, LegacyDefault } };
    `,
    'Wrappers.tsx': wrappers,
    'node_modules/@test/surfaces/index.js':
      'export const makeSurface = () => () => null; export const otherFactory = makeSurface;',
    'node_modules/@emotion/styled/index.js': 'export default () => () => null;',
  };
  withSources(files, (apply) => expect(apply('Wrappers.tsx')).toBe(wrappers));
  withSources(
    files,
    (apply) => {
      const source = apply('Wrappers.tsx');
      expect(source).toContain('<Surface {...contentfulHtmlAttributes?.root} />');
      expect(source).toContain('() => <Other />');
      expect(source).toContain('() => <Legacy />');
    },
    { styledFactories: { '@test/surfaces': ['makeSurface'] } }
  );
});

it('renders root markers through external DOM props and a typed prop selector', async () => {
  type CardProps = {
    slotProps?: { root?: { className?: string }; icon?: { className?: string } };
  };
  const { config, getEvaluations } = withSources(
    {
      'experience-config.ts': `
        import { Direct, Alias, Explicit, Routed, NewRoute, Excluded, Mixed, Instance } from './Wrappers';
        export const experienceConfig = { components: { direct: Direct, alias: Alias, explicit: Explicit, routed: Routed, newRoute: NewRoute, excluded: Excluded, mixed: Mixed, instance: Instance } };
      `,
      'Wrappers.tsx': `
        'use client';
        import { Link as ExternalLink, Card, Badge, Tooltip } from '@test/ui';
        import { Link as SecondAlias } from './barrel';
        const globalThis = {};
        let evaluations = 0;
        class Options {
          get className() { return 'inherited'; }
        }
        const custom = new Options();
        Object.defineProperty(custom, 'title', { value: 'non-enumerable' });
        function slots() {
          evaluations += 1;
          return { root: { className: 'root', title: 'existing' }, icon: { className: 'icon' } };
        }
        export const getEvaluations = () => evaluations;
        export const Direct = ({ label }) => <ExternalLink href="/keep" className="link">{label}</ExternalLink>;
        export const Alias = ({ label }) => <SecondAlias href="/alias">{label}</SecondAlias>;
        export const Explicit = ({ label }) => <Badge>{label}</Badge>;
        export const NewRoute = ({ label }) => <Card>{label}</Card>;
        export const Routed = ({ label }) => {
          const \\u006dergeContentfulProps = () => 'card';
          return <Card className={mergeContentfulProps()} slotProps={slots()}>{label}</Card>;
        };
        export const Excluded = ({ label }) => <Tooltip>{label}</Tooltip>;
        export const Mixed = ({ label }) =>
          label === 'mixed-opted' ? <Excluded label={label} /> : <div>{label}</div>;
        export const Instance = ({ label }) => <Card slotProps={{ root: custom }}>{label}</Card>;
      `,
      'barrel.ts': "export { Link } from '@test/ui';",
      'node_modules/@test/ui/package.json': '{"name":"@test/ui","exports":"./index.jsx"}',
      'node_modules/@test/ui/index.jsx': `
        export const Link = ({ children, ...props }) => <a {...props}>{children}</a>;
        export const Card = ({ slotProps, children, className }) =>
          <article className={className}><span {...slotProps?.root} className={slotProps?.root?.className} title={slotProps?.root?.title}>{children}</span><aside {...slotProps?.icon}/></article>;
        export const Badge = ({ children, ...props }) => <strong {...props}>{children}</strong>;
        export const Tooltip = ({ children, ...props }) => <label {...props}>{children}</label>;
      `,
    },
    (apply, fallbacks) => {
      expect(fallbacks).toEqual([{ from: '@test/ui', name: 'Link' }]);
      const library = evaluateFixture(apply('node_modules/@test/ui/index.jsx'), {});
      const barrel = evaluateFixture(apply('barrel.ts'), { '@test/ui': library });
      const source = apply('Wrappers.tsx');
      expect(source.trimStart()).toMatch(/^'use client';/);
      expect(source.match(/function mergeContentfulProps_\(/g)).toHaveLength(1);
      expect(source).toContain(
        'slotProps={mergeContentfulProps_(slots(), ["root"], contentfulHtmlAttributes?.root)}'
      );
      expect(source).toContain(
        'slotProps={mergeContentfulProps_({ root: custom }, ["root"], contentfulHtmlAttributes?.root)}'
      );
      const wrappers = evaluateFixture(source, {
        '@test/ui': library,
        './barrel': barrel,
      });
      return {
        config: evaluateFixture(apply('experience-config.ts'), { './Wrappers': wrappers })
          .experienceConfig as Config,
        getEvaluations: wrappers.getEvaluations as () => number,
      };
    },
    {
      domTargets: {
        '@test/ui': {
          Badge: true,
          Card: (props: CardProps) => props.slotProps?.root,
          Tooltip: false,
        },
      },
    }
  );

  const ids = [
    'direct',
    'alias',
    'explicit',
    'routed',
    'newRoute',
    'excluded',
    'instance',
    'mixed-native',
    'mixed-opted',
  ];
  const plan = await resolveExperience(
    {
      nodes: ids.map((id) => ({
        id: id + '-node',
        component: {
          sys: {
            type: 'ResourceLink',
            linkType: 'Contentful:Component',
            urn: 'urn/components/' + (id.startsWith('mixed-') ? 'mixed' : id),
          },
        },
        contentProperties: { label: id },
      })),
    },
    config,
    {
      sourceMap: {
        ...minimalSourceMap(),
        nodes: Object.fromEntries(ids.map((id) => [id + '-node', {}])),
      },
    }
  );
  const html = renderToStaticMarkup(
    createElement(ServerExperienceRenderer, { experience: plan, config })
  );
  expect(html).toContain(
    '<a href="/keep" class="link" data-contentful-node-id="direct-node">direct</a>'
  );
  expect(html).toContain(
    '<article class="card"><span class="root" title="existing" data-contentful-node-id="routed-node">routed</span><aside class="icon"></aside></article>'
  );
  expect(html).toContain('<a href="/alias" data-contentful-node-id="alias-node">alias</a>');
  expect(html).toContain('<strong data-contentful-node-id="explicit-node">explicit</strong>');
  expect(html).toContain('<span data-contentful-node-id="newRoute-node">newRoute</span>');
  expect(html).toContain('<label>excluded</label>');
  expect(html).toContain(
    '<div data-contentful-node-id="mixed-native-node" data-contentful-content-property="label">mixed-native</div>'
  );
  expect(html).toContain('<label>mixed-opted</label>');
  expect(html).toContain('<span class="inherited" title="non-enumerable">instance</span>');
  expect(getEvaluations()).toBe(1);
});

it('skips React controls, unsupported local branches and ambiguous nested routes without a fallback', () => {
  const sources = {
    'experience-config.ts': `
      import { Controls, Mixed, Shadowed, Ambiguous } from './Wrappers';
      export const experienceConfig = { components: { controls: Controls, mixed: Mixed, shadowed: Shadowed, ambiguous: Ambiguous }};
    `,
    'Wrappers.tsx': `
      import { Fragment as Wrapper } from 'react';
      import { Link, Card } from '@test/ui';
      import { Local } from './Local';
      export function Controls({ label }) { return <Wrapper>{label}</Wrapper>; }
      export const Mixed = ({ condition }) => condition ? <Link /> : <Local />;
      export const Shadowed = ({ Link }) => <Link />;
      export const Ambiguous = ({ settings }) => <Card {...settings} />;
    `,
    'Local.tsx': 'export const Local = () => <><i/><b/></>;',
    'node_modules/react/package.json': '{"name":"react","exports":"./index.js"}',
    'node_modules/react/index.js': 'export const Fragment = () => null;',
    'node_modules/@test/ui/package.json': '{"name":"@test/ui","exports":"./index.jsx"}',
    'node_modules/@test/ui/index.jsx':
      'export const Link = () => null; export const Card = () => null;',
  };
  withSources(
    sources,
    (apply, fallbacks) => {
      expect(apply('Wrappers.tsx')).toBe(sources['Wrappers.tsx']);
      expect(fallbacks).toEqual([]);
    },
    {
      domTargets: {
        '@test/ui': {
          Card: (props: { slotProps?: { root?: object } }) => props.slotProps?.root,
        },
      },
    }
  );
});

it('leaves manual components untouched and supplies their root, content and slot markers', async () => {
  const manual = `
    export const HandPlaced = ({ title, subtitle, actions, contentfulHtmlAttributes: inspection }) => (
      <main>
        <section {...inspection?.root}>
          <h1 {...inspection?.props?.title}>{title}</h1>
          <p {...inspection?.props?.subtitle}>{subtitle}</p>
          <nav {...inspection?.props?.actions}>{actions}</nav>
        </section>
      </main>
    );
    export const Rest = ({ title, ...props }) =>
      <aside><div {...props.contentfulHtmlAttributes?.root}>{title}</div></aside>;
    export const Computed = ({ title, ['contentfulHtmlAttributes']: inspection }) =>
      <summary {...inspection?.root}>{title}</summary>;
    export const NonNull = (props) => <label {...props!.contentfulHtmlAttributes?.root}>{props.title}</label>;
    export const Dot = (props) => <aside {...props.contentfulHtmlAttributes?.root}>{props.title}</aside>;
    export const Bracket = (props) => <footer {...props['contentfulHtmlAttributes']?.root}>{props.title}</footer>;
    export const Body = (props) => {
      const { contentfulHtmlAttributes: inspection } = props;
      return <address {...inspection?.root}>{props.title}</address>;
    };
    export const Shadow = (props) => {
      const other = (props) => props.contentfulHtmlAttributes;
      const key = ['contentful', 'HtmlAttributes'].join('');
      return <small {...props[key]?.root}>{other({ contentfulHtmlAttributes: props.title })}</small>;
    };
  `;
  const automatic = `
    // A mention of contentfulHtmlAttributes is not a request for manual placement.
    export const Auto = ({ title }) => <article>{title}</article>;
  `;
  const config = withSources(
    {
      'experience-config.ts': `
        import { HandPlaced, Rest, Computed, NonNull, Dot, Bracket, Body, Shadow } from './HandPlaced';
        import { Auto } from './Auto';
        export const experienceConfig = { components: {
          handPlaced: { component: HandPlaced, resolveData: () => ({ subtitle: 'resolved subtitle' }) },
          rest: Rest, computed: Computed, nonNull: NonNull, dot: Dot, bracket: Bracket, body: Body, shadow: Shadow, auto: Auto,
        } };
      `,
      'HandPlaced.tsx': manual,
      'Auto.tsx': automatic,
    },
    (apply, _fallbacks, plans) => {
      expect(apply('HandPlaced.tsx')).toBe(manual);
      expect(plans.has('HandPlaced.tsx')).toBe(false);
      expect(apply('Auto.tsx')).not.toBe(automatic);
      return evaluateFixture(apply('experience-config.ts'), {
        './HandPlaced': evaluateFixture(apply('HandPlaced.tsx'), {}),
        './Auto': evaluateFixture(apply('Auto.tsx'), {}),
      }).experienceConfig as Config;
    }
  );

  const refs = [
    'handPlaced',
    'rest',
    'computed',
    'nonNull',
    'dot',
    'bracket',
    'body',
    'shadow',
    'auto',
  ];
  const sourceMap = {
    ...minimalSourceMap(),
    nodes: Object.fromEntries(refs.map((id) => [id, {}])),
  };
  const plan = await resolveExperience(
    {
      nodes: refs.map((id) => ({
        id,
        component: {
          sys: {
            type: 'ResourceLink',
            linkType: 'Contentful:Component',
            urn: 'urn/components/' + id,
          },
        },
        contentProperties: {
          title: id,
          subtitle: 'authored subtitle',
          actions: 'authored actions',
        },
        slots: id === 'handPlaced' ? { actions: [] } : undefined,
      })),
    },
    config,
    { sourceMap }
  );
  const html = renderToStaticMarkup(
    createElement(ServerExperienceRenderer, { experience: plan, config })
  );
  expect(html).toContain('<main><section data-contentful-node-id="handPlaced">');
  expect(html).toContain('<h1 data-contentful-content-property="title">handPlaced</h1>');
  expect(html).toContain('<nav data-contentful-slot="actions"></nav>');
  expect(html).toContain('<p>resolved subtitle</p>');
  expect(html).toContain('<aside><div data-contentful-node-id="rest">rest</div></aside>');
  expect(html).toContain('<summary data-contentful-node-id="computed">computed</summary>');
  expect(html).toContain('<label data-contentful-node-id="nonNull">nonNull</label>');
  expect(html).toContain('<aside data-contentful-node-id="dot">dot</aside>');
  expect(html).toContain('<footer data-contentful-node-id="bracket">bracket</footer>');
  expect(html).toContain('<address data-contentful-node-id="body">body</address>');
  expect(html).toContain('<small>shadow</small>');
  expect(html).toContain('<article data-contentful-node-id="auto"');
  expect(
    renderToStaticMarkup(
      createElement(ServerExperienceRenderer, {
        experience: { ...plan, sourceMap: undefined },
        config,
      })
    )
  ).not.toContain('data-contentful-');
});

it('forwards root markers to a manual shell only when the caller supplies no carrier', async () => {
  const shell = `
    export function Shell({ children, contentfulHtmlAttributes: inspection }) {
      return <section><div {...inspection?.root}>{children}</div></section>;
    }
  `;
  const wrappers = `
    import { Shell } from './Shell';
    export const Parent = ({ style }) => {
      if (style === 'explicit') {
        return <Shell contentfulHtmlAttributes={{ root: { 'data-contentful-node-id': 'authored' } }}>explicit</Shell>;
      }
      if (style === 'spread') {
        return <Shell {...{ contentfulHtmlAttributes: { root: { 'data-contentful-node-id': 'spread' } } }}>spread</Shell>;
      }
      return <Shell>borrowed</Shell>;
    };
  `;
  const config = withSources(
    {
      'experience-config.ts': `
        import { Parent } from './Parent';
        export const experienceConfig = { components: { parent: Parent } };
      `,
      'Parent.tsx': wrappers,
      'Shell.tsx': shell,
    },
    (apply, _fallbacks, plans) => {
      expect(apply('Shell.tsx')).toBe(shell);
      expect(plans.has('Shell.tsx')).toBe(false);
      return evaluateFixture(apply('experience-config.ts'), {
        './Parent': evaluateFixture(apply('Parent.tsx'), {
          './Shell': evaluateFixture(apply('Shell.tsx'), {}),
        }),
      }).experienceConfig as Config;
    }
  );
  const instances = ['borrowed', 'explicit', 'spread'];
  const plan = await resolveExperience(
    {
      nodes: instances.map((id) => ({
        id: 'runtime-' + id,
        component: {
          sys: {
            type: 'ResourceLink',
            linkType: 'Contentful:Component',
            urn: 'urn/components/parent',
          },
        },
        contentProperties: { style: id },
      })),
    },
    config,
    {
      sourceMap: {
        ...minimalSourceMap(),
        nodes: Object.fromEntries(instances.map((id) => ['runtime-' + id, {}])),
      },
    }
  );
  const html = renderToStaticMarkup(
    createElement(ServerExperienceRenderer, { experience: plan, config })
  );
  expect(html).toContain(
    '<section><div data-contentful-node-id="runtime-borrowed">borrowed</div></section>'
  );
  expect(html).toContain(
    '<section><div data-contentful-node-id="authored">explicit</div></section>'
  );
  expect(html).toContain('<section><div data-contentful-node-id="spread">spread</div></section>');
});
