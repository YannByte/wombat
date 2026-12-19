import {defineComponent} from 'cordis';
import type {ReportRendererPort} from '@wombat/protocol/contracts';
import {renderReport} from './report-html.js';
export {renderReport} from './report-html.js';

declare module 'cordis' {
  interface Context { renderer:ReportRendererPort }
}

export const rendererPlugin=defineComponent({
  name:'renderer.offline',revision:1,
  apply(ctx) { ctx.provide('renderer',renderReport); },
});
