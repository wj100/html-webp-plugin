/**
 * HtmlWebpPlugin
 * 将 HTML 中的 <img> 标签转换为 <picture>，提供 WebP + 原格式兜底
 */
const path = require('path');
const fs = require('fs');
const glob = require('glob');

class HtmlWebpPlugin {
  constructor(options = {}) {
    this.options = Object.assign({
      include: /\/img\//,
      exclude: null,
      preserveAttributes: true
    }, options);
  }

  apply(compiler) {
    const processHtml = (html, compilation) => {
      const publicPath = compilation.outputOptions.publicPath || '/';

      return html.replace(/<img([^>]*?)>/gi, (match, attributes) => {
        const srcMatch = attributes.match(/\s+src=["']([^"']+)["']/i);
        if (!srcMatch) {
          return match;
        }

        const src = srcMatch[1];

        if (this.options.include && !this.options.include.test(src)) {
          return match;
        }

        if (this.options.exclude && this.options.exclude.test(src)) {
          return match;
        }

        if (!/\.(png|jpe?g)(\?|$)/i.test(src)) {
          return match;
        }

        let webpSrc = src.replace(/\.(png|jpe?g)(\?[^"']*)?$/i, '.webp$2');
        let finalSrc = src;

        if (publicPath !== '/' && src.startsWith('/') && !src.startsWith('//')) {
          finalSrc = publicPath + src.substring(1);
          webpSrc = publicPath + webpSrc.substring(1);
        }

        const otherAttributes = attributes.replace(/\s+src=["'][^"']+["']/i, '');

        return `<picture><source srcset="${webpSrc}" type="image/webp"><img src="${finalSrc}"${otherAttributes}></picture>`;
      });
    };

    compiler.hooks.compilation.tap('HtmlWebpPlugin', (compilation) => {
      const HtmlWebpackPlugin = compiler.options.plugins
        .map(plugin => plugin && plugin.constructor)
        .find(constructor => constructor && constructor.name === 'HtmlWebpackPlugin');

      if (!HtmlWebpackPlugin) {
        return;
      }

      if (typeof HtmlWebpackPlugin.getHooks === 'function') {
        const hooks = HtmlWebpackPlugin.getHooks(compilation);
        hooks.beforeEmit.tapAsync('HtmlWebpPlugin', (data, cb) => {
          data.html = processHtml(data.html, compilation);
          cb(null, data);
        });
        return;
      }

      if (compilation.hooks && compilation.hooks.htmlWebpackPluginBeforeHtmlProcessing && typeof compilation.hooks.htmlWebpackPluginBeforeHtmlProcessing.tapAsync === 'function') {
        compilation.hooks.htmlWebpackPluginBeforeHtmlProcessing.tapAsync('HtmlWebpPlugin', (data, cb) => {
          data.html = processHtml(data.html, compilation);
          cb(null, data);
        });
        return;
      }

      if (typeof compilation.plugin === 'function') {
        compilation.plugin('html-webpack-plugin-before-html-processing', (data, cb) => {
          data.html = processHtml(data.html, compilation);
          cb(null, data);
        });
        return;
      }

      console.warn('HtmlWebpPlugin: Unsupported HtmlWebpackPlugin version, skip HTML processing.');
    });

    compiler.hooks.done.tapPromise('HtmlWebpPlugin-Cleanup', async (stats) => {
      const outputPath = stats.compilation.outputOptions.path;
      const publicPath = stats.compilation.outputOptions.publicPath || '/';

      if (!outputPath) {
        return;
      }

      const htmlFiles = glob.sync(path.join(outputPath, '**/*.{html,htm}'));
      let cleanedCount = 0;

      htmlFiles.forEach(htmlFile => {
        let html = fs.readFileSync(htmlFile, 'utf8');
        let modified = false;

        html = html.replace(/<picture>\s*<source[^>]+(?:srcset|data-srcset)=["']([^"']+\.webp[^"']*)["'][^>]*>\s*<img([^>]+)>(?:\s*<noscript>.*?<\/noscript>)?\s*<\/picture>/gi,
          (match, webpSrc, imgAttrs) => {
            let webpFilePath = webpSrc.split('?')[0];

            if (publicPath !== '/' && webpFilePath.startsWith(publicPath)) {
              webpFilePath = '/' + webpFilePath.substring(publicPath.length);
            }

            webpFilePath = webpFilePath.replace(/^\/+/, '');
            const webpPath = path.join(outputPath, webpFilePath);

            if (!fs.existsSync(webpPath)) {
              modified = true;
              cleanedCount++;

              const dataSrcMatch = imgAttrs.match(/\s+data-src=["']([^"']+)["']/i);
              if (dataSrcMatch) {
                const realSrc = dataSrcMatch[1];
                const cleanAttrs = imgAttrs.replace(/\s+data-src=["'][^"']+["']/i, '')
                  .replace(/\s+src=["'][^"']+["']/i, ` src="${realSrc}"`)
                  .replace(/\s+loading=["'][^"']*["']/i, '')
                  .replace(/\s+class=["']([^"']*?)lazyload[^"']*["']/i, (m, p1) => p1 ? ` class="${p1.trim()}"` : '');
                return `<img${cleanAttrs}>`;
              }
              return `<img${imgAttrs}>`;
            }
            return match;
          });

        if (modified) {
          fs.writeFileSync(htmlFile, html, 'utf8');
        }
      });

      if (cleanedCount > 0) {
        console.log(`HtmlWebpPlugin: 清理了 ${cleanedCount} 个无效的 picture 标签`);
      }
    });
  }
}

module.exports = HtmlWebpPlugin;

