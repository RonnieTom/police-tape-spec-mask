# 高光遮罩生成器

极简浏览器工具：上传警戒带图稿，在本机生成 GTA V `normal_spec.sps` 使用的高光遮罩贴图。

**线上地址：** <https://ronnietom.github.io/police-tape-spec-mask/>  
**仓库：** <https://github.com/RonnieTom/police-tape-spec-mask>

## 界面

- 纯黑 `#000000`、纯白 `#ffffff` 与中性灰，没有彩色强调、色卡、卡片底色或额外边框。
- 右上角只有太阳 / 月亮图标，点击切换浅色 / 深色。Chromium 用 View Transitions 从右上角向左下方做圆形揭幕；其他浏览器同方向降级，`prefers-reduced-motion` 时直接切换。
- 页面初始只有标题与一个上传框；上传后只显示文件名、换一张、阶段与进度条；完成后只显示预览、下载与重新选择。
- **没有贴图版本选择器**，也没有品牌 / 种子选项。所有输入图稿使用同一套处理方式与同一固定噪声场。
- 没有介绍段落、隐私说明、页脚、版本号或 GitHub 链接等非功能文字。

## 转换

```text
L = 0.2126*R + 0.7152*G + 0.0722*B             （sRGB 值归一化后）
c = clip((L_film - L) / (L_film - L_ink), 0, 1) 油墨覆盖率

film = 0.842 + 0.020*慢噪声 + 0.010*中噪声 + 0.008*横向细纹
ink  = 0.300 + 0.018*油墨噪声 + 0.010*细颗粒

spec = film*(1-c) + ink*c
R = G = B = round(255*spec),  A = 255
```

- 输入：点击或拖入 PNG / JPG / WebP，最大 20 MB、2000 万像素。
- 输出：固定 **2048 × 256**，RGB 等灰度、alpha 255、不透明。
- 裸黄色 LDPE 膜较亮、高光较强；黑墨较暗、更哑。
- GTA V `normal_spec.sps` 以 `specMapIntMask=(1,0,0)` 只采样 R 通道；输出是应按 `Non-Color` 使用的数据贴图。
- **下载贴图** 给 `.dds`：A8R8G8B8 无压缩、完整 12 级 mipmap，共 2,796,348 字节；低层 mip 为 2×2 盒式平均。
- **下载 PNG** 给 2048×256 不透明灰度预览／导入用 PNG，像素来自同一输出画布。
- 全部处理在本机浏览器内，通过 FileReader / Canvas / Blob 完成；没有上传接口、后端、分析脚本或外部依赖。`localStorage` 只保存主题偏好 `spec-mask-theme`。

`assets/noise.png` 是预计算的固定 RGBA8 噪声板：R 通道是带基础值的裸膜光泽场，G 通道是带基础值的油墨光泽场，由 `tools/make_noise_assets.py` 的可平铺高斯随机场生成。浏览器版与桌面 Python 参考公式相同；Canvas 重采样与低层盒式滤波相比 Pillow Lanczos 可能带来很小边缘／低层 mip 差异，颜色阶、尺寸和主视觉一致。

## 本地运行与测试

纯静态站点，无框架、无构建步骤、无外部字体或 CDN：

```powershell
python -m http.server 8000
# http://localhost:8000/
```

```powershell
npm install
npm test
```

`tests/site.test.mjs` 利用 `playwright-core` 驱动本机 Chrome；不在默认位置时设置 `CHROME_PATH`。测试用自己的临时静态服务器和 `tests/fixtures/` 中的合成黄底黑墨图，不依赖用户原图，验证：

1. 标题、极简文案、没有版本选择器或多余文案，浅色为纯白底纯黑字。
2. 切换深色后为纯黑底纯白字，确实调用 `document.startViewTransition`、圆形动画运行并结束、主题持久化。
3. 上传后出现真实多阶段进度；成功后只显示 `转换完成`、预览、下载与文件名，工作区隐藏。
4. `下载贴图` 与 `下载 PNG` 都可下载，尺寸、格式与文件名正确；任意文件名走同一路径，没有版本切换。
5. 不支持文件报错、重新上传、点击 `重新选择` 还原。
6. 390×844 移动视口无横向溢出，深浅主题、上传和结果可用。
7. console error / uncaught exception 为零。

`tests/artifacts/` 的截图、下载样本被 git 忽略。测试图稿由 `tools/make_test_fixtures.py` 生成，不是用户图稿。

```powershell
python tools/make_noise_assets.py   # assets/noise.png（需要 NumPy、Pillow）
python tools/make_test_fixtures.py  # tests/fixtures/*
```

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 极简页面：主题图标、上传框、进度、结果、下载 |
| `styles.css` | 纯黑白变量、少边框、View Transition、移动适配 |
| `app.js` | 主题、拖放 / 校验、像素转换、进度、PNG / DDS / mipmap、下载 |
| `assets/noise.png` | 唯一固定噪声板 |
| `tools/` | 噪声板和测试图生成脚本 |
| `tests/site.test.mjs` | 自动化端到端测试 |
| `.nojekyll` | GitHub Pages 静态发布 |

线上由 GitHub Pages 从 `main` 根目录发布并强制 HTTPS。
