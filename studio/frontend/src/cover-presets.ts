import violet from "./cover-presets/01-violet-drift.svg?inline";
import ember from "./cover-presets/02-ember-cobalt.svg?inline";
import rose from "./cover-presets/03-rose-sky.svg?inline";
import mint from "./cover-presets/04-glacier-mint.svg?inline";
import saffron from "./cover-presets/05-saffron-bloom.svg?inline";
import blue from "./cover-presets/06-blue-hour.svg?inline";

export const coverPresets = [
  { id: "01-violet-drift", label: "紫雾", image: violet },
  { id: "02-ember-cobalt", label: "橙蓝", image: ember },
  { id: "03-rose-sky", label: "粉蓝", image: rose },
  { id: "04-glacier-mint", label: "薄荷青", image: mint },
  { id: "05-saffron-bloom", label: "杏粉", image: saffron },
  { id: "06-blue-hour", label: "暮蓝", image: blue },
] as const;
