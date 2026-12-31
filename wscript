#
# PrintPulse build script (waf). Same as the SDK template, plus two steps:
#  - embed config/index.html into the phone-side JS bundle, so the settings page
#    works without any web hosting
#  - bundle the widget plugin into one file, since the SDK ships plugin scripts
#    as they are, without resolving require()
#
import json
import os.path

top = '.'
out = 'build'


def options(ctx):
    ctx.load('pebble_sdk')


def configure(ctx):
    ctx.load('pebble_sdk')


def embed_config_page(ctx):
    # config_page.js is committed so CloudPebble (which may skip this wscript)
    # and GitHub clones can webpack without a prior local build. When
    # config/index.html is present, refresh the embed so they stay in sync.
    src = ctx.path.find_node('config/index.html')
    dst = ctx.path.find_node('src/pkjs/config_page.js')
    if src is None:
        if dst is None:
            ctx.fatal('config/index.html and src/pkjs/config_page.js are both missing')
        return
    # Drop indentation and blank lines to keep the data: URL small. (waf reads
    # Latin-1 unless told otherwise.)
    text = src.read(encoding='utf-8').lstrip('﻿')
    lines = [line.strip() for line in text.splitlines()]
    html = '\n'.join(line for line in lines if line)
    js = ('// Generated from config/index.html by wscript. Do not edit.\n'
          'module.exports = ' + json.dumps(html) + ';\n')
    out = ctx.path.make_node('src/pkjs/config_page.js')
    if not os.path.exists(out.abspath()) or out.read(encoding='utf-8') != js:
        out.write(js, encoding='utf-8')


# Everything src/plugin/main.js needs, directly or not.
PLUGIN_MODULES = ('model', 'md5', 'http', 'store', 'klipper', 'prusa', 'bambu', 'demo', 'sources')


def bundle_plugin(ctx):
    # Committed like config_page.js, and for the same reason.
    main = ctx.path.find_node('src/plugin/main.js')
    if main is None:
        return
    parts = ['// Generated from src/plugin/main.js and src/pkjs by wscript. Do not edit.',
             '(function () {', 'var modules = {};', 'var loaded = {};',
             'function require(name) {',
             '  if (!loaded[name]) {',
             '    loaded[name] = { exports: {} };',
             '    modules[name](loaded[name], loaded[name].exports, require);',
             '  }',
             '  return loaded[name].exports;',
             '}']
    for name in PLUGIN_MODULES + ('main',):
        node = main if name == 'main' else ctx.path.find_node('src/pkjs/%s.js' % name)
        text = node.read(encoding='utf-8').replace('\r\n', '\n').rstrip('\n')
        parts += ["modules['./%s'] = function (module, exports, require) {" % name, text, '};']
    parts += ["require('./main');", '})();', '']
    js = '\n'.join(parts)
    out = ctx.path.make_node('src/plugin/plugin.js')
    if not os.path.exists(out.abspath()) or out.read(encoding='utf-8') != js:
        out.write(js, encoding='utf-8')


def build(ctx):
    ctx.load('pebble_sdk')
    embed_config_page(ctx)
    bundle_plugin(ctx)

    build_worker = os.path.exists('worker_src')
    binaries = []

    cached_env = ctx.env
    for platform in ctx.env.TARGET_PLATFORMS:
        ctx.env = ctx.all_envs[platform]
        ctx.set_group(ctx.env.PLATFORM_NAME)
        app_elf = '{}/pebble-app.elf'.format(ctx.env.BUILD_DIR)
        ctx.pbl_build(source=ctx.path.ant_glob('src/c/**/*.c'), target=app_elf, bin_type='app')

        if build_worker:
            worker_elf = '{}/pebble-worker.elf'.format(ctx.env.BUILD_DIR)
            binaries.append({'platform': platform, 'app_elf': app_elf, 'worker_elf': worker_elf})
            ctx.pbl_build(source=ctx.path.ant_glob('worker_src/c/**/*.c'),
                          target=worker_elf,
                          bin_type='worker')
        else:
            binaries.append({'platform': platform, 'app_elf': app_elf})
    ctx.env = cached_env

    ctx.set_group('bundle')
    ctx.pbl_bundle(binaries=binaries,
                   js=ctx.path.ant_glob(['src/pkjs/**/*.js',
                                         'src/pkjs/**/*.json',
                                         'src/common/**/*.js']),
                   js_entry_file='src/pkjs/index.js')
