#!/usr/bin/env bash
# 一键打包 mac + windows 桌面客户端
# 流程：build React → electron-builder --mac --win
# 注意：macOS 上交叉打包 Windows 需要 wine（处理 icon/rcedit），否则 icon 会是默认的

set -e

# 1. Node 版本检查
if ! command -v node >/dev/null 2>&1; then
  echo "❌ node 未安装"; exit 1
fi
NODE_VER=$(node -v | sed 's/v\([0-9]*\)\..*/\1/')
if [ "$NODE_VER" -lt 18 ]; then
  echo "⚠️  检测到 Node $(node -v)，electron-builder 需要 18+，建议："
  echo "    nvm use 20"
  exit 1
fi

# 2. 进项目根目录（脚本可能在任意 cwd 执行）
cd "$(dirname "$0")/.."

# 3. 清掉旧产物（避免混淆）
echo "🧹 清掉 dist/ 旧产物..."
rm -rf dist

# 4. 构建 React
echo "🔨 构建 React (npm run build)..."
npm run build

# 5. 打包桌面客户端
echo "📦 打包 mac + windows..."
export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
export ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
node_modules/.bin/electron-builder --mac --win

# 6. 兜底：清掉 .app 的 quarantine + ad-hoc 签名
#    解决「应用已损坏」「无法验证开发者」问题
echo ""
echo "🛡  给 .app 加 ad-hoc 签名..."
for app in dist/mac/*.app dist/mac-arm64/*.app; do
  if [ -d "$app" ]; then
    xattr -cr "$app"
    codesign --force --deep --sign - "$app" 2>&1 | sed "s|^|   [$app] |"
  fi
done

# 6. 输出结果
echo ""
echo "✅ 打包完成，产物在 dist/ 下："
echo ""
echo "🍎 macOS:"
ls -lh dist/*.dmg dist/mac/*.app 2>/dev/null | awk '{print "   ", $NF, "(" $5 ")"}'
echo ""
echo "🪟 Windows:"
ls -lh dist/*.exe 2>/dev/null | awk '{print "   ", $NF, "(" $5 ")"}'