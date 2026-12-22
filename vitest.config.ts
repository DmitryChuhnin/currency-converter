import {defineConfig} from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import path from 'path'

export default defineConfig({
    plugins: [vue()],
    resolve: {
        alias: {'@': path.resolve(__dirname, './src')},
    },
    test: {
        environment: 'jsdom',
        poolOptions: {forks: {execArgv: ['--no-experimental-webstorage']}},
        include: ['tests/unit/**/*.test.ts'],
        restoreMocks: true,
    },
})
