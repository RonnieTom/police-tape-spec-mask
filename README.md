# 高光遮罩生成器

极简、纯浏览器端的 GTA V `normal_spec.sps` 高光遮罩工具：上传警戒带图稿，独立选择 DDS 顶层尺寸与 mipmap 级数，下载遮罩贴图。

**线上地址：** <https://ronnietom.github.io/police-tape-spec-mask/>  
**公开仓库：** <https://github.com/RonnieTom/police-tape-spec-mask>

## 界面

- 纯黑 `#000000`、纯白 `#ffffff`、中性灰；没有彩色强调、卡片底色或装饰性边框。
- 右上角太阳／月亮图标切换浅色／深色。Chromium 用 View Transitions 从右上向左下做圆形揭幕；其他浏览器同方向降级，`prefers-reduced-motion` 时直接切换。
- 转换器正文**不显示任何 LOGO**，没有品牌底块或额外图片。左上角是原生语言名称下拉；页面只保留标题、`DDS` 顶层尺寸下拉、`MIP` 级数下拉、上传框、进度、预览与下载，不需要其他介绍或页脚。用户标志只作为浏览器标签页的 favicon 出现。
- 没有贴图品牌、版本或种子选择；所有图稿使用同一公式、同一固定噪声场。

## 浏览器标签 LOGO（透明 favicon）

标志来源为用户提供的 GitHub 头像原图：<https://avatars.githubusercontent.com/u/284389640?s=400&u=d6a318955c2535b91b563ae7a3d6554befe94a8f&v=4>。原图已下载并自托管在 `assets/logo.png`（400×400 RGBA，SHA-256 `565563f2fd63643ad6ec365c0ac25b76b356c7636cc9834358e84b79a0d5c415`），页面不会再请求 GitHub。

- `assets/favicon.png`：只去掉 `assets/logo.png` 原图的透明外缘、居中放到正方形透明画布（323×323），用于 `<link rel="icon">`。**保留 RGBA 透明背景**（四角 alpha=0，约7.4万个完全透明像素），不加黑色底板、圆角块或任何背景；只做透明裁边，不修改原标志的白色、灰色、薄荷绿渐变、文字或造型。
- `assets/logo.png` 原始400×400透明PNG与派生 favicon 都自托管在仓库；转换器 DOM 中没有任何 logo `<img>`、`.brand` 或 `.brand-mark`，正文截图也不会出现标志。
- `tools/make_logo_assets.py` 可从原始 `assets/logo.png` 重新生成透明裁边 favicon。

## 多语言

支持 **14 种语言**。首次打开读取 `navigator.languages`（其次 `navigator.language`），选择第一个受支持的浏览器语言；**没有匹配就回退英文**。手动在下拉选择后会记住偏好（`localStorage` 键 `spec-mask-language`）；清除站点数据或换未保存过偏好的浏览器上下文时重新自动检测。

| 代码 | 语言 | 代码 | 语言 |
|---|---|---|---|
| `en` | English | `zh-CN` | 简体中文 |
| `zh-TW` | 繁體中文 | `ja` | 日本語 |
| `ko` | 한국어 | `es` | Español |
| `pt` | Português | `fr` | Français |
| `de` | Deutsch | `it` | Italiano |
| `ru` | Русский | `ar` | العربية（RTL） |
| `hi` | हिन्दी | `tr` | Türkçe |

检测规则：`en-US`→`en`，`es-419`→`es`，`pt-BR`→`pt`，`zh-Hans`／`zh-CN`／`zh-SG`→`zh-CN`，`zh-Hant`／`zh-TW`／`zh-HK`／`zh-MO`→`zh-TW`，其余取语言主码匹配；例如 `sv-SE` 等不受支持的语言得到英文。语言切换会立即更新标题、所有按钮、阶段标签、错误消息、可访问标签（`lang`／`dir`／`aria-label`），不打断进行中的转换。翻译在 `translations.js`，键集完整覆盖 14 种语言。

## DDS 顶层尺寸与 MIP 级数（独立）

`DDS` 下拉选择 DDS 的**顶层分辨率**；`MIP` 下拉选择写入 DDS 的 **mipmap 级数**。两者不再绑定。默认是 `4096 × 512` 和 `13`，但顶层尺寸为 `4096 × 512` 时可以任选 `MIP 1–13`：选 `MIP 1` 仍是完整的4096×512顶层，只是只保存1级；选 `MIP 13` 才附带全部缩小层。改变 mip 数**不会改变顶层的分辨率或任何像素**，只改变附带层数、文件大小与远处采样的 mip 表现。更改任一设置会沿用当前图稿自动重新生成，无需重新上传。

唯一的技术上限是：n 级 mipmap 需要顶层最大边至少 `2^(n-1)`，所以某分辨率不能超过它自身的完整链长度。下拉会自动禁用不存在的级数，并在切到更小尺寸时临时钳制显示值；切回大尺寸可恢复原先目标值。下表列出每个顶层尺寸及其最多可选的 mip 级数（此时为完整链的总字节数）：

| DDS 顶层分辨率 | 可选 MIP 范围 | 完整链的 DDS 总字节 |
|---:|---:|---:|
| 4096 × 512（默认） | 1–13 | 11,184,956 |
| 2048 × 256 | 1–12 | 2,796,348 |
| 1024 × 128 | 1–11 | 699,196 |
| 512 × 64 | 1–10 | 174,908 |
| 256 × 32 | 1–9 | 43,836 |
| 128 × 16 | 1–8 | 11,068 |
| 64 × 8 | 1–7 | 2,876 |
| 32 × 4 | 1–6 | 828 |
| 16 × 2 | 1–5 | 316 |
| 8 × 1 | 1–4 | 188 |
| 4 × 1 | 1–3 | 156 |
| 2 × 1 | 1–2 | 140 |
| 1 × 1 | 1 | 132 |

例如顶层4096×512只带1级mip是8,388,736字节，带7级是11,184,256字节；全部13级是11,184,956字节。DDS 是旧式无压缩 A8R8G8B8（R=`00FF0000`,G=`0000FF00`,B=`000000FF`,A=`FF000000`），RGB等灰度，alpha全255。顶层是输出画布原像素，额外每级由上一级2×2盒式平均，直到所选的MIP数量或1×1为止。PNG预览与DDS顶层像素一致；改变MIP数时PNG和DDS顶层哈希完全相同。浏览器使用4096×512噪声母版，小尺寸顶层从母版重采样。

## 转换

```text
L = 0.2126*R + 0.7152*G + 0.0722*B             （sRGB 值归一化后）
c = clip((L_film - L) / (L_film - L_ink), 0, 1) 油墨覆盖率

film = 0.842 + 0.020*慢噪声 + 0.010*中噪声 + 0.008*横向细纹
ink  = 0.300 + 0.018*油墨噪声 + 0.010*细颗粒

spec = film*(1-c) + ink*c
R = G = B = round(255*spec),  A = 255
```

- 输入：点击或拖入 PNG / JPG / WebP，最大20 MB、2000万像素；透明像素按黄色裸膜处理。
- 在原图分辨率计算覆盖率，保留文字／徽章边缘抗锯齿；再把整张图重采样到所选DDS顶层分辨率（铺满整张，不裁剪、不只取左上角）。
- 裸黄色 LDPE 膜较亮、高光较强；黑墨更哑。GTA V `normal_spec.sps` 通过 `specMapIntMask=(1,0,0)` 只采样R通道，输出应按 `Non-Color` 数据贴图用。
- 全部处理在浏览器用 FileReader / Canvas / Blob 完成，无后端、上传接口或统计；`localStorage` 仅保存主题、语言两个偏好键。

`assets/noise.png` 是唯一固定 RGBA8 母版（4096×512）：R为带基础值的裸膜光泽场，G为带基础值的油墨光泽场，由 `tools/make_noise_assets.py` 的可平铺高斯随机场生成。浏览器尺寸采样和低层 mip 盒式滤波可能带来细微像素差异。

## 本地运行与测试

纯静态站点，无框架、无构建、无外部字体或 CDN：

```powershell
python -m http.server 8000
# http://localhost:8000/
```

```powershell
npm install
npm test
```

`tests/site.test.mjs` 使用 `playwright-core` 驱动本机 Chrome（不在默认路径时设置 `CHROME_PATH`），测试自有临时服务器与 `tests/fixtures/` 合成图稿：

1. 英文默认页：正文只有标题、独立DDS尺寸与MIP选项、上传框；纯白背景纯黑字；无版本选择或多余文案。
   - 验证转换器正文没有logo元素／可见图片；`<link rel="icon">`指向本地透明favicon，加载后323×323、四角alpha=0、含透明背景与可见标志；其余功能回归通过。
2. 深色切换：纯黑背景纯白字，确实调用 View Transition、动画运行并结束、主题持久化，遮罩转换结果不变。
3. 真实4096×512合成图上传：多阶段真实进度，默认4096×512、13级mip、11,184,956字节；PNG尺寸4096×512；下载文件名、DDS掩码与灰度alpha验证。
4. **mip独立验证**：固定顶层4096×512逐选MIP 1–13，确认顶层尺寸、PNG尺寸、DDS头宽高始终4096×512，顶层SHA-256全部相同；只改变mips头字段与文件大小（MIP1为8,388,736字节，MIP13为11,184,956字节）。另验证2048×256可分别选12级与7级、1×1只可选1级；切回4096×512后原目标MIP恢复。
5. **13种顶层尺寸**：逐一选择核对PNG自然尺寸、DDS头宽高、自动钳制的最大合法MIP数、完整mip链及准确字节长度；DDS掩码、灰度、alpha255。检查整张合成图的最右墨迹，确认全图都进入输出而非只取左上。
6. **14种浏览器语言**逐种用 Playwright locale 加载，核对 `html lang/dir`、页面标题、上传文案、下载文案、菜单aria等；包含RTL阿拉伯排版无横向溢出。
7. 不支持语言`sv-SE`自动回退英文；错误消息英文；手动切法语后文案、错误、标题即时更新并持久化；`zh-HK`映射繁体中文。
8. 390×844 中文移动端：浅/深主题、上传4096×512 LASD图稿（默认DDS13）和结果显示。
9. console error / uncaught exception 为零。

截图与下载样本写入被忽略的 `tests/artifacts/`。

```powershell
python tools/make_noise_assets.py   # assets/noise.png（NumPy、Pillow）
python tools/make_test_fixtures.py  # tests/fixtures/*
python tools/make_logo_assets.py    # assets/favicon.png（透明）
```

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 极简页面；语言原生名称列表、独立DDS尺寸与MIP选项、上传/进度/结果 |
| `styles.css` | 纯黑白变量、少边框、RTL、View Transition、移动适配 |
| `translations.js` | 14种语言共30余个界面/错误/可访问字符串 |
| `app.js` | 浏览器语言检测与回退、主题、像素转换、可变分辨率与完整mip输出、下载 |
| `assets/noise.png` | 唯一4096×512固定噪声母版 |
| `assets/logo.png` | 用户原标志（400×400透明PNG，自托管） |
| `assets/favicon.png` | 仅用于浏览器标签的323×323透明RGBA标志favicon |
| `tools/` | 噪声板、标志派生、测试图生成脚本 |
| `tests/site.test.mjs` | 自动化端到端验证 |
| `.nojekyll` | GitHub Pages 静态发布 |

线上由 GitHub Pages 从 `main` 根目录发布并强制HTTPS。`index.html` 对样式与脚本使用缓存版本查询，发布新版本后旧标签页刷新即可加载新代码。
