// PM2 进程管理配置：pm2 start ecosystem.config.js
// 首次部署先在项目目录执行 npm ci && npm run build
module.exports = {
  apps: [
    {
      name: "yezi-blog",
      script: "scripts/start-standalone.mjs",
      args: "",
      // 减少短时分配和堆扩张后的常驻内存，不设置老生代硬上限。
      node_args: ["--max-semi-space-size=4", "--heap-growing-percent=20"],
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      // 给 Next standalone 的优雅退出和 after() 任务留出时间。
      kill_timeout: 30000,
      env: {
        NODE_ENV: "production",
        PORT: 3030,
        HOSTNAME: "127.0.0.1",
      },
    },
  ],
};
