import {defineConfig} from '@playwright/test';

// Dedicated offline map fixture and isolated server/results; the normal Playwright config is unchanged.
process.env.WALK_MOCK_MAP??='1';
const port=process.env.WALK_PORT??'3107';
const source=process.env.WALK_SOURCE_PATH;
const phase=process.env.WALK_PHASE??(process.env.WALK_BASELINE==='1'?'baseline':'optimized');
export default defineConfig({
  testDir:'./tests',fullyParallel:false,workers:1,timeout:45000,
  reporter:[['list'],['json',{outputFile:`validation/${phase}-results.json`}]],
  outputDir:`validation/${phase}-artifacts`,
  use:{baseURL:`http://localhost:${port}`,channel:'chrome',headless:true,actionTimeout:10000,trace:'retain-on-failure'},
  webServer:{
    command:`npm.cmd run dev -- --hostname 127.0.0.1 --port ${port}${source?' --webpack':''}`,
    url:`http://localhost:${port}`,cwd:source,reuseExistingServer:false,timeout:120000,
    env:{NEXT_PUBLIC_KAKAO_JS_KEY:'mock-walk-sdk'},
  },
});
