const studioText=locale=>{
  const index=languages.indexOf(locale)
  const entries=`
takeA|采用 A|Use A|A を採用|Usar A|Adopter A|A übernehmen|Принять A|Usar A
trackCopy|复制小节|Copy bars|小節を複製|Copiar compases|Copier les mesures|Takte kopieren|Копировать такты|Copiar compassos
preset|新鼓组轨道|New drum track|ドラム追加|Añadir batería|Ajouter batterie|Neue Schlagzeugspur|Создать ударные|Nova bateria
limit|超出可用范围，已保留原工程|Limit exceeded · original kept|上限超過・元の作品を保持|Límite superado · original intacto|Limite dépassée · original conservé|Limit überschritten · Original behalten|Лимит превышен · оригинал сохранён|Limite excedido · original mantido
stopExport|导出已取消|Export cancelled|書き出しを中止|Exportación cancelada|Export annulé|Export abgebrochen|Экспорт отменён|Exportação cancelada
lowGain|低频增益|Low shelf|低域ゲイン|Graves|Graves|Bässe|Низкие частоты|Graves
compression|压缩|Compression|圧縮|Compresión|Compression|Kompression|Компрессия|Compressão
lfoRate|LFO 速率|LFO rate|LFO 速度|Vel. LFO|Vitesse LFO|LFO-Rate|Частота LFO|Taxa LFO
lfoDepth|LFO 深度|LFO depth|LFO 深さ|Intensidad LFO|Profondeur LFO|LFO-Tiefe|Глубина LFO|Intensidade LFO
drums|鼓组|Drums|ドラム|Batería|Batterie|Schlagzeug|Ударные|Bateria
curveOn|曲线控制中，开启录写可写入|Curve active · enable Write to record|自動化中・書込で記録|Curva activa · activa Grabar|Courbe active · activer Écrire|Kurve aktiv · Schreiben zum Aufnehmen|Для записи включите Запись|Curva ativa · ative Gravar
midiInfo|仅音符 · 量化至 1/16|Notes only · 1/16 grid|音符のみ・16分|Solo notas · 1/16|Notes seules · 1/16|Nur Noten · 1/16|Только ноты · 1/16|Só notas · 1/16
studio|多轨工作站|Studio|スタジオ|Estudio|Studio|Studio|Студия|Estúdio
back|短曲|Score|楽譜|Partitura|Partition|Partitur|Партитура|Partitura
demo|示例曲|Demo|デモ|Demo|Démo|Demo|Демо|Demo
new|新建|New|新規|Nuevo|Nouveau|Neu|Создать|Novo
bring|复制短曲 · 音色会变|Copy score · new sounds|楽譜を複製・音色変更|Copiar · cambia el sonido|Copier · nouveaux sons|Kopie · neue Klänge|Копия · новый звук|Copiar · novos sons
redo|重做|Redo|やり直す|Rehacer|Rétablir|Wiederholen|Повторить|Refazer
track|轨道|Track|トラック|Pista|Piste|Spur|Дорожка|Faixa
stem|当前轨|Stem|選択トラック|Pista actual|Piste active|Einzelspur|Стем|Faixa atual
mute|静音|Mute|ミュート|Silenciar|Muet|Stumm|Выкл.|Silenciar
solo|独听|Solo|ソロ|Solo|Solo|Solo|Соло|Solo
piano|电钢琴|Electric piano|エレピ|Piano eléctrico|Piano électrique|E-Piano|Электропиано|Piano elétrico
pluck|拨弦|Pluck|撥弦|Punteo|Pincé|Zupfen|Щипок|Dedilhado
bass|贝斯|Bass|ベース|Bajo|Basse|Bass|Бас|Baixo
pad|铺底|Pad|パッド|Pad|Nappe|Fläche|Пэд|Pad
lead|主音|Lead|リード|Solista|Solo|Lead|Лид|Solo
sample|采样|Sample|サンプル|Muestra|Échantillon|Sample|Сэмпл|Amostra
pan|声像|Pan|パン|Panorama|Panoramique|Panorama|Панорама|Panorama
volume|音量|Volume|音量|Volumen|Volume|Pegel|Громкость|Volume
cutoff|低通截止|Cutoff|カットオフ|Corte|Coupure|Grenzfrequenz|Срез|Corte
resonance|共振|Resonance|共鳴|Resonancia|Résonance|Resonanz|Резонанс|Ressonância
attack|起音|Attack|アタック|Ataque|Attaque|Anstieg|Атака|Ataque
release|释放|Release|リリース|Relajación|Relâchement|Ausklingen|Затухание|Liberação
delay|延迟|Delay|ディレイ|Retardo|Délai|Delay|Задержка|Atraso
reverb|混响|Reverb|リバーブ|Reverb|Réverbération|Hall|Реверберация|Reverb
drive|失真|Drive|歪み|Distorsión|Saturation|Verzerrung|Перегруз|Distorção
auto|截止自动化|Cutoff automation|カットオフ自動化|Automatizar corte|Automatisation du filtre|Filterautomation|Автоматизация среза|Automação de corte
write|录写|Write|書込|Grabar|Écrire|Schreiben|Запись|Gravar
pin|存为 A|Capture A|A に記録|Capturar A|Mémoriser A|A merken|Запомнить A|Capturar A
listenA|试听 A|Play A|A を再生|Escuchar A|Écouter A|A hören|Слушать A|Ouvir A
listenB|当前版本|Current|現在|Actual|Actuelle|Aktuell|Текущая|Atual
hint2|点空格写音，拖动移音，双击删除|Click to add · drag to move · double-click to delete|クリックで追加・ドラッグ移動・ダブルクリック削除|Clic para añadir · arrastrar para mover · doble clic para borrar|Clic pour ajouter · glisser pour déplacer · double-clic pour supprimer|Klick erstellt · Ziehen verschiebt · Doppelklick löscht|Щелчок создаёт · тяните для переноса · двойной удаляет|Clique para inserir · arraste para mover · clique duplo para excluir
loss|将替换当前内容。请先导出需要保留的工程。|Replace current work? Export a copy first to keep it.|置き換えます。残す場合は先に保存してください。|¿Reemplazar? Exporta primero para conservarlo.|Remplacer ? Exportez pour conserver une copie.|Ersetzen? Zum Behalten zuerst exportieren.|Заменить? Сначала сохраните копию.|Substituir? Exporte antes para manter uma cópia.
local|仅此标签页 · 请导出工程留存|Tab only · export to keep|タブ内のみ・保存は書き出し|Solo pestaña · exporta para guardar|Onglet seul · exportez pour garder|Nur im Tab · zum Sichern exportieren|Только вкладка · сохраните копию|Só nesta aba · exporte para manter
errors|无法应用，请检查格式、范围或重叠音符|Check format, limits or overlapping notes|形式・範囲・重複を確認|Revisa formato, límites o solapamiento|Vérifiez format, limites ou doublons|Format, Grenzen oder Überlappung prüfen|Проверьте формат, пределы или наложение|Verifique formato, limites ou sobreposição
clear|清空曲线|Clear curve|曲線を消去|Borrar curva|Effacer courbe|Kurve löschen|Сброс кривой|Limpar curva
voice|音色|Sound|音色|Sonido|Son|Klang|Тембр|Som
bars|小节数|Bars|小節数|Compases|Mesures|Takte|Такты|Compassos
apply2|确认|Confirm|確認|Confirmar|Confirmer|Bestätigen|Подтвердить|Confirmar
`.trim().split('\n').map(row=>row.split('|'))
  return {...dictionary(locale),...Object.fromEntries(entries.map(row=>[row[0],row[index<0?2:index+1]]))}
}
