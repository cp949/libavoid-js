import argparse
import logging
import os
from pathlib import Path
from shutil import rmtree, copyfile
from typing import Literal

from adaptagrams_source import prepare_sources
from process_utils import execute_command


SOURCE_FILES = [
  'hyperedgeimprover',
  'geomtypes',
  'hyperedgetree',
  'makepath',
  'connend',
  'actioninfo',
  'connectionpin',
  'obstacle',
  'junction',
  'shape',
  'hyperedge',
  'vertices',
  'mtst',
  'connector',
  'graph',
  'router'
]
ADAPTAGRAMS_VERSION = "1.0.9"
# ADAPTAGRAMS_VERSION 태그가 가리켜야 하는 commit. 태그가 옮겨지면 build를 멈춘다.
ADAPTAGRAMS_COMMIT = "4e6a54e11b9c5b8c6dc0226b404e29bb21eb20f7"
ADAPTAGRAMS_REPOSITORY = "https://github.com/Aksem/adaptagrams.git"
# ADAPTAGRAMS_VERSION에 적용하는 libavoid 수정. 파일 이름 순서로 적용한다.
PATCHES_DIR = Path(__file__).parent.resolve() / 'patches'
# 태그만으로는 image 내용이 바뀔 수 있어 manifest list digest로 고정한다.
EMSDK_IMAGE = "emscripten/emsdk:7.0.0@sha256:6bd7aef93408b10bf7b36642cb7c91119b302f720b9ec2d20439f73cf07fe894"

logging.basicConfig()
logger = logging.getLogger()
logger.setLevel(logging.DEBUG)


def compiler_sources():
  """
  Space-separated libavoid sources to compile, relative to the repository root.
  """
  compiler_sources = ''
  for source_file in SOURCE_FILES:
    compiler_sources += f' ./build/adaptagrams/cola/libavoid/{source_file}.cpp'
  
  # add dependencies that has no public class interfaces
  compiler_sources += ' ' + ' '.join([
    './build/adaptagrams/cola/libavoid/geometry.cpp',
    './build/adaptagrams/cola/libavoid/visibility.cpp',
    './build/adaptagrams/cola/libavoid/uniqueid.cpp'
  ])
  # sources for that bindings are not implemented yet
  compiler_sources += ' ' + ' '.join([
    './build/adaptagrams/cola/libavoid/viscluster.cpp',
    './build/adaptagrams/cola/libavoid/orthogonal.cpp',
    './build/adaptagrams/cola/libavoid/scanline.cpp',
    './build/adaptagrams/cola/libavoid/vpsc.cpp',
  ])
  return compiler_sources


def compile(generated_sources_dir, dist_dir_name, debug=False, environment: Literal["web,worker"] | Literal["node"] = "web,worker"):
  try:
    os.mkdir(dist_dir_name)
  except FileExistsError:
    ...

  args = ''
  if debug:
    #  -s DISABLE_EXCEPTION_CATCHING=0
    args += ' -gsource-map --source-map-base http://localhost:8080/ -s RUNTIME_LOGGING=1 -s ASSERTIONS=1 -s EXIT_RUNTIME=1'
  else:
    # closure minifies the glue; keep it release-only so debug glue stays readable
    # release 플래그의 근거는 저장소 루트의 docs/design/01-wasm-abort.md "release build 플래그"에 있다.
    # - ASSERTIONS=1은 유지한다. 빼면 아래가 달라지고 test/loading.test.mjs가 실패한다.
    #   - import가 맞지 않는 WebAssembly.Module의 load() 오류가 LinkError에서 TypeError로 바뀐다.
    #   - embind의 인자 개수 검사와 타입 변환 검사가 없어진다.
    #   - load() 실패 오류 메시지에 ". Build with -sASSERTIONS for more info."가 붙는다.
    # - EXIT_RUNTIME은 켜지 않는다. libavoid는 exit()와 atexit()를 부르지 않고 module은 종료하지 않는다.
    # - NDEBUG는 정의하지 않는다. COLA_ASSERT를 켜 둔다.
    args += '-O3 -s ASSERTIONS=1 -flto --closure 1'  # -s DISABLE_EXCEPTION_CATCHING=0

  libavoid_js_dir_path = Path(__file__).parent.parent.resolve()
  # list of parameters: https://emsettings.surma.technology/
  # ALLOW_TABLE_GROWTH and ALLOW_TABLE_GROWTH are needed for support of larger diagrams. Without them runtime is out of memory with ~10 shapes and 2 connections between all of them
  # DYNAMIC_EXECUTION=0 keeps embind from generating its invokers with `new Function`, so the module runs where eval is
  # forbidden (e.g. a Content-Security-Policy without 'unsafe-eval'). EMBIND_AOT generates them at build time instead,
  # so calls stay as fast as with the generated ones.
  execute_command(f"""
  docker run \
  --rm \
  -v {str(libavoid_js_dir_path)}:/src -w /src/ \
  -u {os.getuid()}:{os.getgid()} \
  {EMSDK_IMAGE} \
  em++ {args} \
    -lembind \
    -fwasm-exceptions \
    -s LLD_REPORT_UNDEFINED \
    -s FILESYSTEM=0 \
    -s MODULARIZE=1 \
    -s EXPORT_ES6=1 \
    -s EXPORT_NAME="'initAvoidModule'" \
    -s ENVIRONMENT="{environment}" \
    -s ABORT_ON_WASM_EXCEPTIONS=1 \
    -s ALLOW_MEMORY_GROWTH=1 \
    -s ALLOW_TABLE_GROWTH=1 \
    -s EXCEPTION_STACK_TRACES \
    -s DYNAMIC_EXECUTION=0 \
    -s EMBIND_AOT \
    -Ibuild/adaptagrams/cola/ \
    /src/embind/bindings.cpp \
    {compiler_sources()} \
    -o /src/build/{dist_dir_name}/libavoid.js
  """, logger)
  # -s CLOSURE_WARNINGS=error .. will show all warnings and errors, but also of emcc
  # -g .. for debug, -g4 is max level with source maps for browser
  # EXPORT_NAME ...  explanation: https://stackoverflow.com/a/30153119
  # source-map-base is required for browser recognition of source maps
  # -s STRICT=1 \
  # -s SAFE_HEAP=1 \
  # -fsanitize=address \
  # -e EMCC_AUTODEBUG=1 \

  # old params:
  # --no-entry \
  # -sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE=$addFunction \
  # -s EXPORTED_FUNCTIONS=['_malloc'] \


def compile_sanitizer(dist_dir_name='dist_sanitizer'):
  """
  Maintainer-only build with AddressSanitizer + LeakSanitizer for
  `pnpm leakcheck` (tools/leakcheck/). Node only, unoptimised enough for
  readable reports; exports __lsan_do_recoverable_leak_check so JS can run a
  leak check after a scenario. Not shipped.
  """
  try:
    os.mkdir(dist_dir_name)
  except FileExistsError:
    ...
  libavoid_js_dir_path = Path(__file__).parent.parent.resolve()
  execute_command(f"""
  docker run \
  --rm \
  -v {str(libavoid_js_dir_path)}:/src -w /src/ \
  -u {os.getuid()}:{os.getgid()} \
  {EMSDK_IMAGE} \
  em++ -O1 -g -fsanitize=address \
    -lembind \
    -fwasm-exceptions \
    -s FILESYSTEM=0 \
    -s MODULARIZE=1 \
    -s EXPORT_ES6=1 \
    -s EXPORT_NAME="'initAvoidModule'" \
    -s ENVIRONMENT=node \
    -s ALLOW_MEMORY_GROWTH=1 \
    -s ALLOW_TABLE_GROWTH=1 \
    -s EXPORTED_FUNCTIONS=___lsan_do_recoverable_leak_check,_malloc,_free \
    -Ibuild/adaptagrams/cola/ \
    /src/embind/bindings.cpp \
    {compiler_sources()} \
    -o /src/build/{dist_dir_name}/libavoid.mjs
  """, logger)


def main():
  """
  Run emcc compiler
  """
  parser = argparse.ArgumentParser(description='Build the libavoid-js wasm modules.')
  parser.add_argument('--sanitizer', action='store_true',
                      help='only build the AddressSanitizer variant into build/dist_sanitizer (for pnpm leakcheck)')
  options = parser.parse_args()

  # build directory
  try:
    os.mkdir('build')
  except FileExistsError:
    ...
  os.chdir('build')

  # build sources
  prepare_sources(Path('./adaptagrams'), ADAPTAGRAMS_REPOSITORY, ADAPTAGRAMS_VERSION, ADAPTAGRAMS_COMMIT,
                  PATCHES_DIR)

  if options.sanitizer:
    logger.info('Build sanitizer version')
    compile_sanitizer()
    return

  # remove old build data if exists
  logger.info('Remove old builds if they exist')
  dirs_to_recreate = [
    'generated_web',
    'generated_debug',
    'generated_node',
    'dist_debug',
    'dist_web',
    'dist_node',
    '../dist',
    '../debug-src/generated',
    '../debug-dist',
    '../src/generated'
  ]
  for dir_to_delete in dirs_to_recreate:
    try:
      rmtree(dir_to_delete)
    except FileNotFoundError:
      ...

  for dir_to_create in dirs_to_recreate:
    try:
      os.mkdir(dir_to_create)
    except FileExistsError:
      ...

  logger.info('Build debug version')
  output_dir = 'generated_debug'
  compile(output_dir, 'dist_debug', debug=True)
  copyfile('dist_debug/libavoid.js', '../debug-src/generated/libavoid.js')
  copyfile('dist_debug/libavoid.wasm', '../debug-src/generated/libavoid.wasm')
  copyfile('dist_debug/libavoid.wasm.map', '../debug-src/generated/libavoid.wasm.map')
  
  logger.info('Build production version for web')
  output_dir = 'generated_web'
  compile(output_dir, 'dist_web', debug=False)
  copyfile('dist_web/libavoid.js', '../src/generated/libavoid.js')
  copyfile('dist_web/libavoid.wasm', '../src/generated/libavoid.wasm')

  logger.info('Build production version for node')
  output_dir = 'generated_node'
  compile(output_dir, 'dist_node', debug=False, environment='node')
  # wasm is the same for all envs, copy only js
  copyfile('dist_node/libavoid.js', '../src/generated/libavoid.mjs')


if __name__ == '__main__':
  main()
