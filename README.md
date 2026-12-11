# 凉皮拼豆

一个面向移动端 H5 的拼豆图纸生成器，可按小红书小工具离线容器规范运行。

上传一张图片后，工具会在本地完成颜色量化并生成拼豆图纸，支持 MARD 色卡、网格坐标、色号、去背景、描边、镜像、自动裁切和闪粉熨烫预览。核心功能不依赖服务端，运行时不发起网络请求。

## 功能

- 图片上传与移动端图纸编辑，默认使用 MARD 迷你豆色卡
- 32、52、64、78、104、144 阶梯豆板尺寸
- 12、20、30、40 阶梯颜色数量
- 格内 2-means 主导色采样：高方差区域保留真实主色，减少面积平均造成的灰边和低对比过渡
- 少数色连通性过滤：只有连成细线/小块的深色细节才保留，避免照片噪点
- 自适应对比度拉伸与按图聚类选色，优先使用彼此有区分度的色卡颜色
- 图像调整面板：细节为 7 档（极简、柔和、自然、标准、清晰、精细、极致），颜色和尺寸为阶梯档位；拖动细节时直接预览最终豆色
- 横纵坐标、10 格辅助线、格内色号和四种网格显示状态
- 单格橡皮、水平镜像、增量白色描边
- 基于角点匹配和连通背景种子的去背景
- 根据内容边界自动裁切并保留一格 Padding
- 按内容区域自适应缩放的闪粉熨烫预览
- 预览图和图纸均导出为不透明 JPG，使用放大 200% 的毛玻璃原图背景并压暗
- 信息面板分别估算 2.6mm 迷你豆和 5mm 标准豆的成品尺寸
- 图纸和预览图保存到系统相册

## 项目结构

```text
.
├── minitool-bead/
│   ├── index.html
│   ├── css/
│   ├── js/
│   └── assets/
├── tests/
│   └── engine.test.js
├── scripts/
│   └── package.sh
├── THIRD_PARTY_NOTICES.md
└── README.md
```

`minitool-bead/` 是可直接运行的静态站点，也是小工具 ZIP 的根目录内容。

## 本地运行

项目不需要安装依赖。启动静态文件服务器：

```bash
python3 -m http.server 8765
```

然后访问：

```text
http://127.0.0.1:8765/minitool-bead/
```

不要直接使用 `file://` 打开页面。保存到相册等能力依赖小红书小工具容器；普通浏览器只能验证界面和大部分交互。

## 测试

```bash
node tests/engine.test.js
```

检查全部 JavaScript 语法：

```bash
for file in minitool-bead/js/*.js; do node --check "$file" || exit 1; done
```

## 打包

```bash
./scripts/package.sh 2.8.3
```

产物输出到 `dist/minitool-bead-v2.8.3.zip`，ZIP 根目录直接包含 `index.html`。

## 兼容性与验证

- 目标运行环境：小红书小工具离线容器
- JavaScript 基线：Chrome 61 / WebView 61，按 ES2017 编写
- 不使用外部 CDN、模块脚本、内联脚本或运行时网络请求
- 上传到创服平台后，应依次完成平台模拟器、Android 真机和 iOS 真机验证

普通浏览器冒烟测试不等同于小工具容器或真机验收。

## 第三方代码

拼豆量化与图纸生成引擎参考并适配了 [MirrorPin](https://github.com/lmy414/MirrorPin) 的核心算法。详细许可信息见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

细节采样与自适应选色参考了以下 MIT 项目的思路，并重新实现为经典脚本：

- [Pindou-Studio](https://github.com/Aswellle/Pindou-Studio)：边缘感知的格内主导色采样、加权 K-means 色卡子集
- [perler-beads](https://github.com/Zippland/perler-beads)：主导色 / 平均色双模式
- [PixelOE](https://github.com/KohakuBlueleaf/PixelOE)：对比度感知下采样与轮廓增强
