import { useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";
import { colors } from "../../components/ui";
import { api } from "../../lib/api";
import { buildCoachContext } from "../../lib/coachContext";
import { personaById } from "../../lib/personas";
import { useApp } from "../../lib/store";
import type { ChatMessage } from "../../lib/types";

const HISTORY_SENT = 30; // most recent messages sent to the trainer

const SUGGESTIONS = [
  "What's my workout today?",
  "I'm sore, should I still train?",
  "Swap an exercise I don't like",
  "What should I eat before the gym?",
];

export default function Chat() {
  const { data, update } = useApp();
  const persona = personaById(data.personaId);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  async function send(text: string) {
    const content = text.trim();
    if (!content || sending || !data.profile || !data.personaId) return;
    setInput("");
    const withUser: ChatMessage[] = [...data.chat, { role: "user", content }];
    await update({ chat: withUser });
    setSending(true);
    try {
      // The API needs the conversation to start with a user turn.
      let history = withUser.slice(-HISTORY_SENT);
      while (history.length && history[0].role !== "user") history = history.slice(1);
      const { reply } = await api.chat(data.personaId, data.profile, buildCoachContext(data), history);
      await update({ chat: [...withUser, { role: "assistant", content: reply }] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      await update({ chat: [...withUser, { role: "assistant", content: `⚠️ ${msg}` }] });
    } finally {
      setSending(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      <FlatList
        ref={listRef}
        data={data.chat}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => {
          const mine = item.role === "user";
          return (
            <View
              style={{
                alignSelf: mine ? "flex-end" : "flex-start",
                maxWidth: "85%",
                backgroundColor: mine ? persona.color : colors.card,
                borderRadius: 18,
                paddingHorizontal: 14,
                paddingVertical: 10,
              }}
            >
              <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{item.content}</Text>
            </View>
          );
        }}
        ListFooterComponent={
          sending ? <Text style={{ color: colors.muted, marginTop: 6 }}>{persona.name} is typing…</Text> : undefined
        }
      />
      {data.chat.length <= 1 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
          {SUGGESTIONS.map((s) => (
            <Pressable
              key={s}
              onPress={() => send(s)}
              style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}
            >
              <Text style={{ color: colors.text, fontSize: 13 }}>{s}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={{ flexDirection: "row", padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={`Message ${persona.name}`}
          placeholderTextColor={colors.muted}
          multiline
          style={{
            flex: 1,
            color: colors.text,
            backgroundColor: colors.card,
            borderRadius: 20,
            paddingHorizontal: 14,
            paddingVertical: 10,
            maxHeight: 120,
          }}
        />
        <Pressable
          onPress={() => send(input)}
          disabled={sending || !input.trim()}
          style={{
            backgroundColor: persona.color,
            borderRadius: 20,
            paddingHorizontal: 16,
            justifyContent: "center",
            opacity: sending || !input.trim() ? 0.5 : 1,
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "700" }}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
