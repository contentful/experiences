'use client';

import {
  defineComponent,
  defineExperienceTemplate,
  type Config,
} from '@contentful/experiences-react/client';
import {
  ContentCard,
  CodedTemplate,
  readContent,
  type CardProps,
  type TemplateProps,
} from './Content';

export const experienceConfig: Config = {
  components: {
    codedComponent: defineComponent<CardProps>({
      resolveData: ({ content }) => readContent(content, 'codedComponent'),
      component: ContentCard,
    }),
  },
  experienceTemplates: {
    codedExperienceTemplate: defineExperienceTemplate<TemplateProps>({
      resolveData: ({ content }) => readContent(content, 'codedExperienceTemplate'),
      component: CodedTemplate,
    }),
  },
};
