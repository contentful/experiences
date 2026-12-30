'use client';

import { type Config } from '@contentful/experiences-nextjs/client';
import { ContentCard, CodedTemplate } from './ExperienceContent';

export const browserRegistry: Config = {
  components: { codedComponent: ContentCard },
  experienceTemplates: { codedExperienceTemplate: CodedTemplate },
};
