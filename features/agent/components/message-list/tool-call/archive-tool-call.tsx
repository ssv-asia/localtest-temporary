import { memo, useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Archive, Check, ChevronDown, ChevronUp, FilePlus, FileText, FolderOpen } from "lucide-react-native";
import { Colors, Fonts } from "@/constants/theme";
import type { ToolCallInfo } from "../../../types";
import { CodePreview } from "../code-preview";

export const ArchiveToolCall = memo(function ArchiveToolCall({ tc, isDark }: { tc: ToolCallInfo; isDark: boolean }) {
  const colors = isDark ? Colors.dark : Colors.light;
  const [expanded, setExpanded] = useState(tc.name === "archive_change");
  const [openFiles, setOpenFiles] = useState<Record<string, boolean>>({});
  const changes = tc.archiveChanges ?? [];
  const files = tc.archiveFiles ?? [];
  const toggleFile = useCallback((path: string) => setOpenFiles((current) => ({ ...current, [path]: !current[path] })), []);
  const title = tc.name === "archive_change" ? "Archive files updated" : "Archive action";

  return (
    <View style={[styles.card, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}>
      <Pressable onPress={() => setExpanded((value) => !value)} style={styles.header} accessibilityRole="button">
        <View style={[styles.iconWrap, { backgroundColor: isDark ? "rgba(168,125,255,0.16)" : "rgba(111,66,193,0.10)"}]}>
          {tc.name === "archive_change" ? <FileText size={16} color={colors.tint} /> : <Archive size={16} color={colors.tint} />}
        </View>
        <View style={styles.heading}>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          {!!tc.archiveName && <Text style={[styles.archive, { color: colors.textTertiary }]} numberOfLines={1}>{tc.archiveName}</Text>}
        </View>
        <View style={styles.status}><Check size={14} color={isDark ? "#3FB950" : "#1A7F37"} /><Text style={[styles.statusText, { color: isDark ? "#3FB950" : "#1A7F37" }]}>Verified</Text></View>
        {expanded ? <ChevronUp size={15} color={colors.textTertiary} /> : <ChevronDown size={15} color={colors.textTertiary} />}
      </Pressable>
      {!!tc.result && <Text style={[styles.summary, { color: colors.textSecondary }]}>{tc.result}</Text>}
      {expanded && changes.length > 0 ? (
        <View style={styles.list}>
          {changes.map((change) => {
            const isOpen = openFiles[change.path] ?? false;
            const folder = change.path.includes("/") ? change.path.slice(0, change.path.lastIndexOf("/")) : "";
            return (
              <View key={change.path} style={[styles.fileCard, { borderColor: colors.border, backgroundColor: colors.background }]}>
                <Pressable onPress={() => toggleFile(change.path)} style={styles.fileHeader} accessibilityRole="button">
                  {change.action === "created" ? <FilePlus size={15} color={isDark ? "#3FB950" : "#1A7F37"} /> : <FileText size={15} color={colors.tint} />}
                  <View style={styles.fileNameWrap}>
                    <Text style={[styles.filePath, { color: colors.text }]} numberOfLines={1}>{change.path}</Text>
                    {!!folder && <View style={styles.folderRow}><FolderOpen size={11} color={colors.textTertiary} /><Text style={[styles.folderText, { color: colors.textTertiary }]} numberOfLines={1}>{folder}</Text></View>}
                  </View>
                  <Text style={[styles.added, { color: isDark ? "#3FB950" : "#1A7F37" }]}>+{change.added}</Text>
                  <Text style={[styles.removed, { color: isDark ? "#F85149" : "#CF222E" }]}>−{change.removed}</Text>
                  {isOpen ? <ChevronUp size={14} color={colors.textTertiary} /> : <ChevronDown size={14} color={colors.textTertiary} />}
                </Pressable>
                {isOpen && change.diff ? <View style={[styles.diff, { borderTopColor: colors.border }]}><CodePreview code={change.diff} isDark={isDark} language="diff" showLineNumbers={false} maxHeight={240} /></View> : null}
                {isOpen && !change.diff ? <Text style={[styles.noDiff, { color: colors.textTertiary }]}>The file changed; a detailed preview is unavailable for this edit.</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {expanded && files.length ? (
        <View style={styles.list}>
          {files.map((path) => <View key={path} style={styles.createdFile}><FilePlus size={14} color={isDark ? "#3FB950" : "#1A7F37"} /><Text style={[styles.filePath, { color: colors.textSecondary }]} numberOfLines={1}>{path}</Text></View>)}
        </View>
      ) : null}
      {expanded && !changes.length && !files.length && tc.result ? <Text style={[styles.detail, { color: colors.textSecondary }]}>{tc.result}</Text> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 4, gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconWrap: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  heading: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 12, fontFamily: Fonts.sansSemiBold },
  archive: { fontSize: 10, fontFamily: Fonts.sans },
  status: { flexDirection: "row", alignItems: "center", gap: 3 },
  statusText: { fontSize: 10, fontFamily: Fonts.sansMedium },
  summary: { fontSize: 11, lineHeight: 16, fontFamily: Fonts.sans, paddingLeft: 38 },
  list: { gap: 6, paddingLeft: 4 },
  fileCard: { borderWidth: 1, borderRadius: 9, overflow: "hidden" },
  fileHeader: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 9 },
  fileNameWrap: { flex: 1, minWidth: 0, gap: 2 },
  filePath: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.mono, flexShrink: 1 },
  folderRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  folderText: { fontSize: 9, fontFamily: Fonts.sans },
  added: { fontSize: 10, fontFamily: Fonts.mono },
  removed: { fontSize: 10, fontFamily: Fonts.mono },
  diff: { borderTopWidth: StyleSheet.hairlineWidth, padding: 7 },
  noDiff: { padding: 9, fontSize: 10, fontFamily: Fonts.sans },
  createdFile: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 8, paddingVertical: 4 },
  detail: { fontSize: 11, lineHeight: 16, fontFamily: Fonts.sans, paddingHorizontal: 4 },
});
