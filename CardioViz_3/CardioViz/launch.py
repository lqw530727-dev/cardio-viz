"""Windows offline bootstrap. No dependency is installed into the system environment."""
import os
import sys
import pathlib
import subprocess
import hashlib

ROOT = pathlib.Path(__file__).resolve().parent
os.chdir(ROOT)
if sys.version_info[:2] != (3,11) or sys.maxsize < 2**32:
    sys.exit("需要 Windows 64 位 Python 3.11。")
requirements = ROOT / 'requirements.txt'
signature = hashlib.sha256(requirements.read_bytes()).hexdigest()[:10]
packages = ROOT / '.venv' / ('dependencies-' + signature)
ready = packages / '.ready'
if not ready.exists():
    print("首次运行，正在从压缩包附带的离线依赖准备本地环境，请稍候。",flush=True)
    subprocess.run([sys.executable,'-I','-m','pip','--isolated','install','--disable-pip-version-check',
                    '--no-cache-dir','--no-index','--no-deps','--no-compile','--upgrade',
                    '--find-links','offline','--target',str(packages),'-r',str(requirements)],check=True)
    ready.touch()
sys.path[:0]=[str(ROOT/'backend'),str(packages)]
os.environ.setdefault('OMP_NUM_THREADS','4')
print("正在加载 V2 服务和模型，请保留此窗口。",flush=True)
if '--check' in sys.argv:
    import main,websockets,uvicorn
    print(main.health_check())
else:
    import run_app
    run_app.main()
