# 随身衣橱

随身衣橱是本地优先的手机衣橱原型。网页版可浏览衣物、管理存放位置、记录实付价与穿着次数、保存搭配，并在设备上抠图。

## 网页体验

用 Edge 或 Chrome 打开 `web/dist/index.html`。这是可离线使用的单文件版本。进入「整理 → 数据备份」可导出或导入衣橱记录、照片和搭配。

## 本地 AI

在环境变量中为服务端配置 `WARDROBE_AI_BASE_URL`、`WARDROBE_AI_API_KEY` 和 `WARDROBE_AI_MODEL`。网关需要支持 `/v1/chat/completions`。通过运行环境设置密钥，备份文件和密钥不属于发布内容。

```sh
node web/build.mjs
node web/ai-server.mjs
```

浏览器访问 `http://127.0.0.1:8765/`。成功配置后 Today 显示「AI 挑一套」。它基于候选衣物的品类、颜色和季节排序。浏览器本地文件与 HTTP 页面使用各自的存储空间，可以用「数据备份」迁移。

## 开发

```sh
node --test tests/model.test.cjs tests/backup.test.cjs tests/ai-server.test.cjs
```

Android 工程与网页版共用界面和本地抠图资源，使用 Android 系统相机和文件选择器。构建需要 Node.js、JDK 17、Android SDK Platform 35 与 Build Tools 35.0.0，运行 `bash build-android.sh` 生成调试签名 APK。

示例照片出处记录在 [web/demo/ATTRIBUTION.md](web/demo/ATTRIBUTION.md)。模型和运行时许可位于 [web/cutout-assets](web/cutout-assets)，图标许可位于 [Lucide-LICENSE.txt](Lucide-LICENSE.txt)。
