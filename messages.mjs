export const languages=['zh','en','ja','es','fr','de','ru','pt']
const rows=`
title|一起音乐|Music Together|一緒に音楽|Música juntos|Musique ensemble|Gemeinsam musizieren|Музыка вместе|Música em conjunto
description|一起写旋律、改鼓点、试听并导出整曲。|Edit melodies and drums, listen and export a whole song.|旋律とドラムを編集し、試聴して全曲を書き出します。|Edita melodías y percusión, escucha y exporta la pieza.|Modifiez mélodie et batterie, écoutez et exportez le morceau.|Melodien und Schlagzeug bearbeiten, anhören und exportieren.|Редактируйте мелодию и ударные, слушайте и экспортируйте трек.|Edite melodias e bateria, ouça e exporte a música.
tool|打开后先读取，再凭最新 view 操作曲谱。|Open then read. Use the latest view for score operations.|開いて読み取り、最新の view で編集します。|Abre y lee. Usa la última view para editar.|Ouvrez et lisez. Utilisez la dernière view pour modifier.|Öffnen und lesen. Mit aktueller view bearbeiten.|Откройте и прочитайте. Используйте последнюю view для правки.|Abra e leia. Use a última view para editar.
connecting|正在连接…|Connecting…|接続中…|Conectando…|Connexion…|Verbindungsaufbau…|Подключение…|Conectando…
connected|已连接当前会话，离开前请保存|Connected. Save before leaving.|接続済み。終了前に保存してください。|Conectado. Guarda antes de salir.|Connecté. Enregistrez avant de quitter.|Verbunden. Vor dem Verlassen speichern.|Подключено. Сохраните перед выходом.|Conectado. Salve antes de sair.
offline|请打开当前会话的音乐面板并检查连接|Open the music panel in this session and check the connection.|このセッションの音楽パネルを開き、接続を確認してください。|Abre el panel musical de esta sesión y revisa la conexión.|Ouvrez le panneau de musique de cette session et vérifiez la connexion.|Musikfenster dieser Sitzung öffnen und Verbindung prüfen.|Откройте панель музыки в этой сессии и проверьте соединение.|Abra o painel de música desta sessão e verifique a conexão.
occupied|已有音乐面板|Panel already open|パネルは開いています|Panel ya abierto|Panneau déjà ouvert|Bereits geöffnet|Панель уже открыта|Painel já aberto
retry|重连|Reconnect|再接続|Reconectar|Reconnecter|Neu verbinden|Переподключить|Reconectar
scoreActive|当前是短曲页，工作站未打开。|The score is active. The studio is closed.|楽譜を表示中です。スタジオは閉じています。|La partitura está activa. El estudio está cerrado.|La partition est active. Le studio est fermé.|Die Partitur ist aktiv. Das Studio ist geschlossen.|Открыта партитура. Студия закрыта.|A partitura está ativa. O estúdio está fechado.
studioUnavailable|当前没有可读取的工作站。|No studio is available to read.|読み取れるスタジオがありません。|No hay un estudio disponible para leer.|Aucun studio accessible en lecture.|Kein Studio zum Auslesen verfügbar.|Нет доступной для чтения студии.|Nenhum estúdio disponível para leitura.
studioUnconfirmed|未能确认工作站读数。|Studio reading unconfirmed.|スタジオの読み取りを確認できません。|Lectura del estudio sin confirmar.|Lecture du studio non confirmée.|Studioabfrage nicht bestätigt.|Данные студии не подтверждены.|Leitura do estúdio não confirmada.
check|操作未确认，请核对当前曲谱|Unconfirmed. Check the score.|未確認です。楽譜を確認してください。|Sin confirmar. Revisa la partitura.|Non confirmé. Vérifiez la partition.|Unbestätigt. Noten prüfen.|Нет подтверждения. Проверьте ноты.|Sem confirmação. Confira a partitura.
open|打开|Open|開く|Abrir|Ouvrir|Öffnen|Открыть|Abrir
close|收起|Hide|隠す|Ocultar|Masquer|Ausblenden|Скрыть|Ocultar
read|读取曲谱|Read score|楽譜を読む|Leer partitura|Lire la partition|Noten lesen|Читать ноты|Ler partitura
save|保存曲谱|Save score|楽譜を保存|Guardar partitura|Enregistrer|Noten speichern|Сохранить ноты|Salvar partitura
export|导出整曲 WAV|Full WAV|全曲 WAV|WAV completo|WAV intégral|Gesamte WAV|Весь WAV|WAV completo
zip|打包带走|Score + WAV|楽譜 + WAV|Partitura + WAV|Partition + WAV|Noten + WAV|Ноты + WAV|Partitura + WAV
song|短曲|Song|曲|Pieza|Morceau|Stück|Трек|Música
listen|播放|Play|再生|Tocar|Lire|Abspielen|Играть|Tocar
stop|停止|Stop|停止|Parar|Arrêter|Stopp|Стоп|Parar
loop|循环|Loop|ループ|Bucle|Boucle|Schleife|Повтор|Repetir
tempo|速度|Tempo|テンポ|Tempo|Tempo|Tempo|Темп|Andamento
undo|撤销|Undo|元に戻す|Deshacer|Annuler|Rückgängig|Отменить|Desfazer
bar|小节|Bar|小節|Compás|Mesure|Takt|Такт|Compasso
all|全曲|Full song|全曲|Todo|Tout|Ganzes Stück|Весь трек|Tudo
ensemble|合奏|Both|合奏|Ambas|Ensemble|Beide|Вместе|Ambas
melody|单听旋律|Melody solo|旋律のみ|Solo melodía|Mélodie seule|Melodie solo|Мелодия|Só melodia
drums|单听鼓点|Drums solo|ドラムのみ|Solo batería|Batterie seule|Drums solo|Ударные|Só bateria
select|选择范围|Select range|範囲を選択|Seleccionar rango|Choisir la plage|Bereich wählen|Выбрать отрезок|Selecionar trecho
none|未选音符|No note selected|音符未選択|Sin nota|Aucune note|Keine Note|Нота не выбрана|Nenhuma nota
length|长度|Length|長さ|Duración|Durée|Länge|Длина|Duração
vol|力度|Velocity|強さ|Fuerza|Vélocité|Anschlag|Сила|Intensidade
del|删除|Delete|削除|Borrar|Supprimer|Löschen|Удалить|Excluir
patch|编辑音符|Edit notes|音符を編集|Editar notas|Modifier les notes|Noten ändern|Правка нот|Editar notas
hint|拖时间尺选段 · 点空格加音 · 拖音符移位 · 双击删除|Drag the ruler to select. Tap to add, drag to move, double-tap to delete.|目盛りをドラッグして選択。タップで追加、ドラッグで移動、ダブルタップで削除。|Arrastra la regla para seleccionar. Toca para añadir, arrastra para mover y toca dos veces para borrar.|Faites glisser sur la règle pour sélectionner. Touchez pour ajouter, glissez pour déplacer, touchez deux fois pour supprimer.|Bereich am Lineal ziehen. Tippen zum Einfügen, ziehen zum Verschieben, doppelt tippen zum Löschen.|Выделите на шкале. Нажмите для добавления, перетащите для сдвига, нажмите дважды для удаления.|Arraste na régua para selecionar. Toque para adicionar, arraste para mover e toque duas vezes para excluir.
variant|选段对听|Compare|聴き比べ|Comparar|Comparer|Vergleichen|Сравнить|Comparar
original|原版|Original|原曲|Original|Original|Original|Оригинал|Original
soft|柔长|Smooth|滑らか|Suave|Doux|Sanft|Плавно|Suave
pulse|跳动|Bouncy|弾む|Rítmico|Sautillant|Federnd|Отрывисто|Rítmico
adopt|采用此版|Apply|採用|Aplicar|Appliquer|Übernehmen|Применить|Aplicar
whole|只改变选段内的完整音符|Only whole notes inside the selection change.|選択範囲内に収まる音符のみ変更します。|Solo cambian las notas enteras dentro de la selección.|Seules les notes entièrement sélectionnées changent.|Nur vollständig ausgewählte Noten ändern sich.|Меняются только целиком выделенные ноты.|Só mudam as notas totalmente selecionadas.
copy|复制鼓点|Copy drums|ドラムをコピー|Copiar batería|Copier la batterie|Drums kopieren|Копировать ударные|Copiar bateria
download|已请求下载，请检查下载目录|Download requested. Check Downloads.|ダウンロード先を確認してください。|Descarga solicitada. Revisa Descargas.|Téléchargement demandé. Vérifiez vos fichiers.|Download angefordert. Downloads prüfen.|Запрошена загрузка. Проверьте папку загрузок.|Download solicitado. Confira a pasta de downloads.
invalid|音符、范围或操作无效，请核对曲谱|Invalid notes, range or action. Check the score.|音符、範囲または操作が無効です。楽譜を確認してください。|Notas, rango o acción no válidos. Revisa la partitura.|Notes, plage ou action non valides. Vérifiez la partition.|Ungültige Noten, Auswahl oder Aktion. Noten prüfen.|Неверные ноты, диапазон или действие. Проверьте партитуру.|Notas, trecho ou ação inválidos. Confira a partitura.
stale|操作已取消，请重新读取当前曲谱|Cancelled. Read the current score again.|キャンセルしました。楽譜を再読込してください。|Cancelado. Vuelve a leer la partitura.|Annulé. Relisez la partition.|Abgebrochen. Noten neu lesen.|Отменено. Прочитайте ноты заново.|Cancelado. Leia a partitura novamente.
audioError|播放失败，请检查音频权限|Playback failed. Check audio permissions.|再生できません。音声の権限を確認してください。|Error de reproducción. Revisa los permisos.|Échec de lecture. Vérifiez les autorisations audio.|Wiedergabe fehlgeschlagen. Audiorechte prüfen.|Сбой воспроизведения. Проверьте разрешения.|Falha na reprodução. Verifique as permissões.
replace|替换当前曲谱和试听方案？请先保存需要的修改。|Replace the score and preview? Save changes first.|楽譜と試聴案を置き換えますか？先に保存してください。|¿Reemplazar partitura y prueba? Guarda los cambios primero.|Remplacer partition et essai ? Enregistrez d’abord.|Noten und Vorschau ersetzen? Zuerst speichern.|Заменить ноты и вариант? Сначала сохраните правки.|Substituir partitura e prévia? Salve antes.
cancel|取消|Cancel|キャンセル|Cancelar|Annuler|Abbrechen|Отмена|Cancelar
modified|已修改|Modified|変更済み|Modificado|Modifié|Geändert|Изменено|Alterado
busy|请先结束手动编辑|Finish editing first|先に編集を終えてください|Termina de editar|Terminez la modification|Bearbeitung zuerst abschließen|Завершите редактирование|Termine a edição
preview|请先采用此版或返回原版|Apply or return to the original first|採用するか原曲に戻してください|Aplica o vuelve al original|Appliquez ou revenez à l’original|Übernehmen oder zum Original zurückkehren|Примените или вернитесь к оригиналу|Aplique ou volte ao original
applied|已采用 {mode} · 修改 {count} 个音符，保留 {kept} 个跨界音|Applied {mode} · Changed {count} · Preserved {kept}|{mode} を採用 · 変更 {count} · 維持 {kept}|Aplicada {mode} · Cambios {count} · Sin tocar {kept}|{mode} appliqué · Modifiées {count} · Conservées {kept}|{mode} übernommen · Geändert {count} · Beibehalten {kept}|Применён {mode} · Изменено {count} · Сохранено {kept}|Aplicada {mode} · Alteradas {count} · Mantidas {kept}
`.trim().split('\n').map(row=>row.split('|'))
export function dictionary(language){
  const index=languages.includes(language)?languages.indexOf(language):1
  return Object.fromEntries(rows.map(row=>[row[0],row[index+1]]))
}
