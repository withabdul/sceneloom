const ALIASES: Record<string, string> = {
  "Inter": "helvetica neue|helvetica|arial|helvetica bold|sf pro|sf pro display|sf pro text|sf pro rounded|avenir|avenir next|lucida grande|geneva|optima|verdana|tahoma|trebuchet ms|calibri|candara|corbel|lucida sans|lucida sans unicode|noto sans|dejavu sans|liberation sans",
  "Montserrat": "futura|din alternate|arial black",
  "League Gothic": "bebas neue",
  "JetBrains Mono": "courier new|courier|sf mono|menlo|monaco|consolas|lucida console|lucida sans typewriter|andale mono|dejavu sans mono|liberation mono",
  "EB Garamond": "garamond|georgia|palatino|palatino linotype|book antiqua|cambria|times|times new roman|dejavu serif|liberation serif",
  "Noto Sans JP": "noto sans japanese|noto sans cjk jp|source han sans jp|yu gothic|meiryo|hiragino sans|hiragino kaku gothic pro|hiragino kaku gothic pron|ms gothic|ms pgothic|ms mincho|ms pmincho|yu mincho|meiryo ui",
  "Noto Sans SC": "noto sans simplified chinese|noto sans cjk sc|source han sans sc|source han sans cn|思源黑体|microsoft yahei|微软雅黑|simhei|黑体|heiti sc|stheiti|hiragino sans gb|wenquanyi micro hei|dengxian|等线|pingfang sc|苹方-简|songti sc|stsong|simsun|宋体|nsimsun|新宋体|kaiti|楷体|仿宋",
  "Noto Sans TC": "noto sans traditional chinese|noto sans cjk tc|source han sans tc|思源黑體|microsoft jhenghei|微軟正黑體|heiti tc|pingfang tc|pingfang hk|苹方-繁|songti tc|pmingliu|mingliu|新細明體|細明體|dfkai-sb|標楷體",
  "Noto Sans KR": "noto sans korean|noto sans cjk kr|source han sans kr|apple sd gothic neo|malgun gothic|맑은 고딕|nanum gothic|나눔고딕|dotum|돋움|dotumche|gulim|굴림|gulimche|batang|바탕|gungsuh|궁서|applegothic",
  "Roboto": "segoe ui",
};

const canonical = new Map(Object.entries(ALIASES).flatMap(([name, others]) => others.split("|").map((other) => [other, name] as const)));

const GENERIC = /^(sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-(sans-serif|serif|monospace)|emoji|math|fangsong|-apple-system|blinkmacsystemfont)$/i;

export const isGenericFont = (family: string): boolean => GENERIC.test(family);

export const canonicalFont = (family: string): string | null => canonical.get(family.toLowerCase()) ?? null;

export const genericFont = (family: string): string | null => (!isGenericFont(family) ? null : /mono/i.test(family) ? "Cousine" : /^(ui-)?serif$/i.test(family) ? "Tinos" : "Inter");
