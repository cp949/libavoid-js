"""
Prepares the libavoid sources that tools/generate.py compiles: the pinned
adaptagrams version with the patches in tools/patches/ applied.
"""
import os
import subprocess
import tempfile
from pathlib import Path


class SourcesError(Exception):
  pass


def _git(source_dir, *args, env=None):
  return subprocess.run(['git', '-C', str(source_dir), *args], env=env, capture_output=True, text=True)


def _matches(source_dir, patches):
  """
  작업 트리가 "HEAD + patches"와 정확히 같으면 True. 임시 index에 patch를 적용해
  기대 상태를 만들므로 작업 트리와 실제 index는 바꾸지 않는다.
  patch가 HEAD에 적용되지 않으면 SourcesError를 던진다.
  """
  with tempfile.TemporaryDirectory() as temp_dir:
    env = {**os.environ, 'GIT_INDEX_FILE': os.path.join(temp_dir, 'index')}
    _git(source_dir, 'read-tree', 'HEAD', env=env).check_returncode()
    for patch in patches:
      result = _git(source_dir, 'apply', '--cached', str(patch), env=env)
      if result.returncode != 0:
        raise SourcesError(f'{patch.name} does not apply to {source_dir}:\n{result.stderr}')
    # 새 index에는 stat 정보가 없어, 갱신해야 내용이 같은 파일을 같다고 판단한다.
    _git(source_dir, 'update-index', '-q', '--refresh', env=env)
    unchanged = _git(source_dir, 'diff', '--quiet', env=env).returncode == 0
    untracked = _git(source_dir, 'ls-files', '--others', '--exclude-standard', env=env).stdout
    return unchanged and not untracked


def prepare_sources(source_dir, repository, version, expected_commit, patches_dir):
  """
  Makes `source_dir` a checkout of tag v`version` with every *.patch of
  `patches_dir` applied in name order. Clones it if missing. An existing
  checkout is used only if it is that tag, either unmodified or already patched
  with exactly these patches; otherwise raises SourcesError and leaves it as is.
  The tag must point to `expected_commit`, for a new clone as well.
  """
  source_dir = Path(source_dir).resolve()
  patches = sorted(Path(patches_dir).resolve().glob('*.patch'))
  tag = f'v{version}'
  remedy = f'Delete {source_dir} and run the build again.'

  if not source_dir.exists():
    subprocess.run(['git', 'clone', repository, '-b', tag, str(source_dir)], check=True)

  # .git이 없는 디렉터리에서 `git -C`를 실행하면 바깥 저장소를 다루게 된다.
  if not (source_dir / '.git').exists():
    raise SourcesError(f'{source_dir} is not a git checkout. {remedy}')

  head = _git(source_dir, 'rev-parse', '--verify', 'HEAD').stdout.strip()
  tagged = _git(source_dir, 'rev-parse', '--verify', f'refs/tags/{tag}^{{commit}}').stdout.strip()
  if not tagged or head != tagged:
    raise SourcesError(f'{source_dir} is not at {tag}. {remedy}')
  if head != expected_commit:
    raise SourcesError(
      f'{source_dir} is at {head}, expected {expected_commit} for {tag}. {remedy} '
      f'If it stops again, the tag has moved or the expected commit does not belong to this version.'
    )

  if _matches(source_dir, patches):
    return
  if not _matches(source_dir, []):
    raise SourcesError(
      f'{source_dir} does not match {tag} with the patches in {patches_dir} '
      f'(local changes, or patches that have changed since they were applied). {remedy}'
    )
  for patch in patches:
    _git(source_dir, 'apply', str(patch)).check_returncode()
