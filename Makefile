.PHONY: setup rootfs dashboard run run-root test clean

setup:            ## install Python + Node dependencies
	pip install -r requirements.txt
	cd dashboard && npm install

rootfs:           ## download Alpine rootfs for real namespace isolation (once)
	./minidocker/setup_rootfs.sh

dashboard:        ## build the React dashboard (served by the masters)
	cd dashboard && npm run build

run:              ## start 3 masters + 3 workers (dev mode, no root needed)
	python3 scripts/run_cluster.py

run-root:         ## start with real namespaces + cgroups v2 (Ubuntu, needs sudo + rootfs)
	sudo env "PATH=$$PATH" python3 scripts/run_cluster.py

test:
	python3 -m pytest -q

clean:
	rm -rf data logs
