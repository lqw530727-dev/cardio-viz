import sys, subprocess, shutil
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

def main():
    root=Path(__file__).resolve().parent
    out=root/'public-dist'; work=root/'public-build'
    if out.exists() or work.exists(): raise RuntimeError('Use a fresh source directory. Refusing to overwrite existing build directories.')
    backend=root/'backend'
    work.mkdir()
    templates=root/'release_templates'
    hidden=['uvicorn.logging','uvicorn.loops','uvicorn.loops.auto','uvicorn.protocols','uvicorn.protocols.http','uvicorn.protocols.http.auto','uvicorn.protocols.websockets','uvicorn.protocols.websockets.auto','uvicorn.lifespan','uvicorn.lifespan.on','websockets','websockets.legacy','websockets.legacy.server','sqlalchemy.sql.default_comparator','sklearn.utils._typedefs','sklearn.neighbors._partition_nodes','sklearn.model_selection','sklearn.metrics']
    args=[sys.executable,'-m','PyInstaller','--onedir','--name','CardioViz','--paths',str(backend),'--distpath',str(out),'--workpath',str(work),'--specpath',str(work),'--collect-all','lightgbm','--collect-all','shap','--collect-data','sklearn']
    for name in hidden:args+=['--hidden-import',name]
    subprocess.run(args+[str(backend/'run_app.py')],cwd=root,check=True)
    app=out/'CardioViz'
    shutil.copytree(root/'frontend',app/'frontend')
    for name in ('data','models'):
        (app/name).mkdir()
        shutil.copyfile(templates/(name+'_README.txt'),app/name/'README.txt')
    for n in ('README.txt','DATA_SOURCE.txt','llm_config.example.json'):
        shutil.copyfile(templates/n,app/n)
    shutil.copytree(root/'THIRD_PARTY_LICENSES',app/'THIRD_PARTY_LICENSES')
    docs=app/'docs'; docs.mkdir()
    shutil.copyfile(root/'requirements.txt',docs/'requirements.txt')
    boot=docs/'release-bootstrap';boot.mkdir()
    for n in ('run_app.py','release_initializer.py','prepare_and_train.py'):
        shutil.copyfile(backend/n,boot/n)
    archive=root/'CardioViz-3.8-Windows-x64.zip'
    with ZipFile(archive,'x',ZIP_DEFLATED,compresslevel=6) as z:
        for p in sorted(app.rglob('*')):
            if not p.is_file():continue
            rel=p.relative_to(app).as_posix()
            if rel.lower().startswith(('_internal/sklearn/datasets/data/','_internal/sklearn/datasets/images/','_internal/sklearn/datasets/descr/')):continue
            if rel.lower().endswith(('.csv','.csv.gz','.db','.sqlite','.sqlite3','.joblib','.pptx','.docx','.pdf','llm_config.json')):continue
            z.write(p,'CardioViz/'+rel)
    with ZipFile(archive) as z:
        assert z.testzip() is None
        assert set(n for n in z.namelist() if n.startswith('CardioViz/data/'))=={'CardioViz/data/README.txt'}
        assert set(n for n in z.namelist() if n.startswith('CardioViz/models/'))=={'CardioViz/models/README.txt'}
    print('Clean archive assembled at',archive)
    print('Verify in a fresh extraction before publishing.')

if __name__=='__main__': main()
