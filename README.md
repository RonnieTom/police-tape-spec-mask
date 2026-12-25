# SPEC / MASK

一个很小的浏览器端 GTA V 高光遮罩生成器：上传 LAPD / LASD 警戒带图稿，在本机生成 `normal_spec.sps` 使用的高光强度贴图。

**线上地址：** <https://ronnietom.github.io/police-tape-spec-mask/>

## 功能

- 点击选择或拖入 PNG / JPG / WebP 图稿，最大 20 MB、2000 万像素。
- 固定输出 **2048 × 256**，RGB 等灰度、alpha 255、不透明。
- 可按文件名自动选择 LAPD / LASD 光泽方案，也可在右上角下拉框手动切换。
- 转换阶段显示真实的读取、像素分析、混合、编码进度。
- 下载 `.dds`（A8R8G8B8，无压缩，12 级 mipmap）或 `.png`（直接预览 / 再导入）。
- 文件只在浏览器内通过 Canvas / Blob 处理，没有上传接口、后端或统计脚本。
- 浅色 / 深色两套主题，右上角太阳、月亮图标按钮。Chromium 使用 View Transitions 从右上角向左下方做圆形揭幕动画；不支持该 API 的浏览器退回同方向的遮罩动画，`prefers-reduced-motion` 时直接切换。
- 单页原生 HTML / CSS / JavaScript，没有框架、构建步骤、外部字体或 CDN。

## 转换规则

这是给黄底、黑墨印刷的 LDPE 警戒带图稿用的遮罩，不是通用 AI 滤镜。

```text
L = 0.2126*R + 0.7152*G + 0.0722*B             （sRGB 值归一化后）
c = clip((L_film - L) / (L_film - L_ink), 0, 1) 油墨覆盖率

film = 0.842 + 0.020*慢噪声 + 0.010*中噪声 + 0.008*横向细纹
ink  = 0.300 + 0.018*油墨噪声 + 0.010*细颗粒

spec = film*(1-c) + ink*c
R = G = B = round(255*spec),  A = 255
```

裸黄色 LDPE 膜较亮、高光较强；黑墨更哑。GTA V `normal_spec.sps` 用 `specMapIntMask=(1,0,0)` 只采样 R 通道，输出应按 `Non-Color` 数据贴图使用。

原图稿亮度在源像素上算覆盖率，再重采样到目标尺寸；文字、徽章边缘保留抗锯齿灰度。`assets/noise-lapd.png` 和 `noise-lasd.png` 是预计算的 RGBA8 噪声板：R 通道为带基础值的裸膜光泽场，G 通道为带基础值的油墨光泽场，由 `tools/make_noise_assets.py` 使用 NumPy 可平铺高斯随机场生成。

浏览器版与桌面 Python 工具使用同一公式与噪声种子。浏览器 Canvas 的缩放及 DDS 低层 mip 盒式滤波与 Pillow Lanczos 实现略有差别，所以边缘像素或低层 mip 可能有微小差异；实测真实 LAPD/LASD 图稿的 2048×256 输出 R 均值分别为 0.74283 / 0.75264，对应桌面版 0.74266 / 0.75259。文件格式、尺寸、主色阶、透明设计和可用性一致。

## 本地运行

纯静态站点，无需构建：

```powershell
cd D:\DUI测试模型\spec-mask-web
python -m http.server 8000
# 打开 http://localhost:8000/
```

也可以直接把整个目录发布到任意静态站点。线上为 GitHub Pages，配置为 `main` 分支根目录、HTTPS。

## 测试

```powershell
npm install
npm test
```

`tests/site.test.mjs` 使用 `playwright-core` 驱动本机 Chrome；不在默认路径时设置 `CHROME_PATH`。测试会在本机启动一个临时静态服务器并验证：

1. 浅色默认、太阳/月亮图标、切换时确实调用 `document.startViewTransition`、圆形动画运行并结束、主题写入 `localStorage`。
2. 上传 `tests/fixtures/lapd_art.png`：进度出现多个真实阶段、完成后显示 2048×256 灰度预览、下载 DDS 与 PNG。
3. 上传 `tests/fixtures/lasd_art.png`：文件名自动选中 LASD 方案，输出为 LASD 噪声种子。
4. 手动切换方案会以当前文件重新转换；无效文件报错；“换一张”清空并回到上传框。
5. 390×844 移动视口无横向溢出，深浅色、上传与结果布局可见。
6. 页面无 console error / uncaught exception。

测试截图、下载样本写入 `tests/artifacts/`，不提交到仓库。测试用图在 `tests/fixtures/`，是专门生成的合成黄底黑墨图，不是用户原图稿。

另外可用以下脚本重建静态资源：

```powershell
python tools/make_noise_assets.py   # 两张 RGBA 噪声板
python tools/make_test_fixtures.py  # 两张测试图稿
```

需要 NumPy、Pillow，以及 Windows `arialbd.ttf` / `ariali.ttf`（仅测试图生成脚本用）。

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 页面结构、太阳/月亮 SVG、上传与结果控件 |
| `styles.css` | 方框式视觉、深浅主题变量、View Transition、移动适配 |
| `app.js` | 主题切换、拖放/文件校验、像素转换、进度、PNG/DDS/mipmap 写入和下载 |
| `assets/noise-*.png` | LAPD、LASD 固定光泽噪声场 |
| `tools/` | 噪声板、测试图生成脚本 |
| `tests/site.test.mjs` | 自动化交互和文件格式验证 |

## DDS 输出

页面写出的 DDS 是旧式无压缩 A8R8G8B8（颜色掩码 R=`00FF0000`、G=`0000FF00`、B=`000000FF`、A=`FF000000`），2048×256 完整 mip 链 12 级，总大小 **2,796,348 字节**。顶层直接来自输出灰度像素，alpha 始终为 255；低层为 2×2 盒式平均。不是 BC7，没有 sRGB 伽马编码，不重新生成或修改输入图稿本身。

## 隐私

- 没有服务器端上传、账号、分析、cookie、localStorage 中只保存主题偏好（`spec-mask-theme`）。
- 选择图稿后由 `FileReader` / Canvas 在本机内存中处理，关闭页面即丢弃。
- 下载链接由 `URL.createObjectURL` 生成，并在换图或重置时撤销。
