#!/bin/bash
S="${1:?dossier de travail (contient blender/env)}"
$S/blender/env/bin/python $S/harnais/console-pieces.py $S/console-rendu ${1:-40} $2 > $S/harnais/console-rendu.log 2>&1
cd $S/harnais; python3 console-contact.py $S/console-rendu $S/captures/console-pieces1.png molette,select,inter,robinet,levier; python3 console-contact.py $S/console-rendu $S/captures/console-pieces2.png tirette,touche,poussoir,cache,poignee,vis,bague,fente
echo TERMINE
