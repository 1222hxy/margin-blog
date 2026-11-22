import {
  chunkToString,
  createComponent,
  markHTMLString,
  renderHead,
  renderSlotToString,
  renderTemplate,
} from "astro/runtime/server/index.js";

// The original YhkLab shell consumes HTML. Resolve Astro's slot instructions
// first so MDX islands, their hydration scripts, and component styles survive.
export const RenderReadingSlot = createComponent(async (result, props: {
  compose: (body: string, head: string) => string;
}, slots) => {
  const slot = await renderSlotToString(result, slots.default);
  const head = chunkToString(result, renderHead());
  const body = chunkToString(result, slot);
  return renderTemplate`${markHTMLString(props.compose(body, head))}`;
});
