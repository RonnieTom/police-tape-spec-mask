# 高光遮罩生成器

极简、纯浏览器端的 GTA V `normal_spec.sps` 高光遮罩工具：上传警戒带图稿，选择 DDS 清晰度，下载遮罩贴图。

**线上地址：** <https://ronnietom.github.io/police-tape-spec-mask/>  
**公开仓库：** <https://github.com/RonnieTom/police-tape-spec-mask>

## 界面

- 纯黑 `#000000`、纯白 `#ffffff`、中性灰；没有彩色强调、卡片底色或装饰性边框。
- 右上角太阳／月亮图标切换浅色／深色。Chromium 用 View Transitions 从右上向左下做圆形揭幕；其他浏览器同方向降级，`prefers-reduced-motion` 时直接切换。
- 左上角是原生语言名称下拉。页面只保留标题、`DDS 1–13` 清晰度下拉及当前分辨率、上传框、进度、预览与下载，不需要其他介绍或页脚。
- 没有贴图品牌、版本或种子选择；所有图稿使用同一公式、同一固定噪声场。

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

## DDS 清晰度 1–13

`DDS` 下拉提供 **1 到 13**，默认 **13**。数字越大，顶层贴图越清晰；右侧实时显示对应分辨率。选择后会写入实际输出顶端尺寸并生成从该级到 `1×1` 的完整 mip 链，**每档的 mipmap 数量也正好等于所选数字**。更改选择会沿用当前图稿重新生成，无需重新上传。

| 清晰度 | 顶层分辨率 | mip 级数 | DDS 总字节 |
|---:|---:|---:|---:|
| 13（默认） | 4096 × 512 | 13 | 11,184,956 |
| 12 | 2048 × 256 | 12 | 2,796,348 |
| 11 | 1024 × 128 | 11 | 699,196 |
| 10 | 512 × 64 | 10 | 174,908 |
| 9 | 256 × 32 | 9 | 43,836 |
| 8 | 128 × 16 | 8 | 11,068 |
| 7 | 64 × 8 | 7 | 2,876 |
| 6 | 32 × 4 | 6 | 828 |
| 5 | 16 × 2 | 5 | 316 |
| 4 | 8 × 1 | 4 | 188 |
| 3 | 4 × 1 | 3 | 156 |
| 2 | 2 × 1 | 2 | 140 |
| 1 | 1 × 1 | 1 | 132 |

公式：第 N 档顶层 `2^(N-1) × max(1, 2^(N-4))`，随后不断减半至 `1×1`，共 N 级。DDS 为旧式无压缩 A8R8G8B8（R=`00FF0000`,G=`0000FF00`,B=`000000FF`,A=`FF000000`），RGB等灰度，alpha全255，顶层直接是输出画布，低层为2×2盒式平均。PNG 预览与 DDS 顶层像素一致。浏览器中的4096×512噪声母版与最高档13匹配；低档从母版重采样到对应尺寸。旧的2048×256固定输出相当于现在第12档。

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
- 在原图分辨率计算覆盖率，保留文字／徽章边缘抗锯齿；再重采样到所选清晰度分辨率。
- 裸黄色 LDPE 膜较亮、高光较强；黑墨更哑。GTA V `normal_spec.sps` 通过 `specMapIntMask=(1,0,0)` 只采样R通道，输出应按 `Non-Color` 数据贴图用。
- 全部处理在浏览器用 FileReader / Canvas / Blob 完成，无后端、上传接口或统计；`localStorage` 仅保存主题、语言两个偏好键。

`assets/noise.png` 是唯一固定 RGBA8 母版（4096×512）：R为带基础值的裸膜光泽场，G为带基础值的油墨光泽场，由 `tools/make_noise_assets.py` 的可平铺高斯随机场生成。浏览器高分档接近桌面 Python 配方，低档重采样和低层 mip 盒式滤波可能带来细微像素差异。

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

1. 英文默认页：仅标题、DDS清晰度与分辨率、上传框；纯白背景纯黑字；无版本选择或多余文案。
2. 深色切换：纯黑背景纯白字，确实调用 View Transition、动画运行并结束、主题持久化，遮罩转换结果不变。
3. 真实4096×512合成图上传：多阶段真实进度，默认DDS13输出4096×512、13级mip、11,184,956字节；PNG尺寸4096×512；下载文件名、DDS掩码与灰度alpha验证。
4. 改选DDS12与DDS1：自动从保留的图稿重新转换，分别得到2048×256/12级/2,796,348字节与1×1/1级/132字节；小尺寸预览不会撑坏页面。
5. **DDS 1–13全矩阵**：逐档选择，核对界面分辨率、PNG自然尺寸、DDS头宽高、mip数、准确字节长度、灰度及alpha255、完整mip链。
6. **14种浏览器语言**逐种用 Playwright locale 加载，核对 `html lang/dir`、页面标题、上传文案、下载文案、菜单aria等；包含RTL阿拉伯排版无横向溢出。
7. 不支持语言`sv-SE`自动回退英文；错误消息英文；手动切法语后文案、错误、标题即时更新并持久化；`zh-HK`映射繁体中文。
8. 390×844 中文移动端：浅/深主题、上传4096×512 LASD图稿（默认DDS13）和结果显示。
9. console error / uncaught exception 为零。

截图与下载样本写入被忽略的 `tests/artifacts/`。

```powershell
python tools/make_noise_assets.py   # assets/noise.png（NumPy、Pillow）
python tools/make_test_fixtures.py  # tests/fixtures/*
```

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 极简页面；语言原生名称列表、DDS 1–13选项、上传/进度/结果 |
| `styles.css` | 纯黑白变量、少边框、RTL、View Transition、移动适配 |
| `translations.js` | 14种语言共30余个界面/错误/可访问字符串 |
| `app.js` | 浏览器语言检测与回退、主题、像素转换、可变分辨率与完整mip输出、下载 |
| `assets/noise.png` | 唯一4096×512固定噪声母版 |
| `tools/` | 噪声板、测试图生成脚本 |
| `tests/site.test.mjs` | 自动化端到端验证 |
| `.nojekyll` | GitHub Pages 静态发布 |

线上由 GitHub Pages 从 `main` 根目录发布并强制HTTPS。`index.html` 对样式与脚本使用缓存版本查询，发布新版本后旧标签页刷新即可加载新代码。
