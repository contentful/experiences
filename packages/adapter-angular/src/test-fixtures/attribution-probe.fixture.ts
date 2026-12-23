import { Component } from '@angular/core';

import { injectContentfulComponent } from '../context.js';

@Component({
  selector: 'cf-attribution-probe-fixture',
  template: `<span data-keys [attr.data-json]="json()">{{ keys() }}</span>`,
})
export class AttributionProbeFixture {
  private readonly contentful = injectContentfulComponent();

  protected json(): string {
    return JSON.stringify(this.contentful()?.attribution ?? null);
  }

  protected keys(): string {
    return this.contentful()?.attribution?.keys.join(',') ?? '';
  }
}
