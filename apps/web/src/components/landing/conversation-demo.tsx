"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Bell, CalendarDays, Check, CheckCheck, ListChecks, Play, RotateCcw, SkipForward } from "lucide-react";
import { LiaLogo } from "@/components/brand/lia-logo";
import styles from "./landing.module.css";

const scenarios = [
  { name: "Lembrete", icon: Bell, question: "Lia, me lembra amanhã às 14h de ir ao médico.", answer: "Combinado! Vou lembrar você 30 minutos antes.", passage: "Amanhã, às 13:30", emoji: "🩺", title: "Hora de ir ao médico", detail: "Sua consulta começa às 14h.", time: "13:30", action: "Estou a caminho", secondary: "Adiar 10 min", success: "Perfeito! Marquei que você já está a caminho.", other: "Certo! Vou lembrar novamente em 10 minutos." },
  { name: "Agenda", icon: CalendarDays, question: "Lia, o que tenho para hoje?", answer: "Aqui está sua agenda de quinta-feira, 15 de outubro.", passage: "Seu dia, organizado", emoji: "📅", title: "Sua próxima reunião", detail: "Reunião com a equipe · das 14h às 15h.", time: "10:24", action: "Ver meu dia", secondary: "Ver detalhes", success: "Seu dia: reunião às 14h e revisão da proposta às 16h.", other: "Reunião com a equipe · quinta-feira, 15/10, das 14h às 15h." },
  { name: "Tarefa", icon: ListChecks, question: "Lia, coloca revisar a proposta na minha lista de tarefas.", answer: "Anotado! A proposta já está na sua lista.", passage: "Uma coisa a menos na cabeça", emoji: "✅", title: "Revisar a proposta", detail: "Sua tarefa está pronta para acompanhar.", time: "10:24", action: "Concluir tarefa", secondary: "Ver minha lista", success: "Boa! Revisar a proposta foi concluída.", other: "Na sua lista: revisar a proposta e enviar o relatório." },
] as const;

export function ReminderDemo() {
  const [selected, setSelected] = useState(0);
  const [state, setState] = useState<"pending" | "done" | "later">("pending");
  const [phase, setPhase] = useState(3);
  const [playing, setPlaying] = useState(false);
  const reducedMotion = useReducedMotion();
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const scenario = scenarios[selected];

  function clearTimers() { timers.current.forEach(clearTimeout); timers.current = []; }
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (reducedMotion) { clearTimers(); setPhase(3); setPlaying(false); }
  }, [reducedMotion]);

  function select(index: number) { clearTimers(); setSelected(index); setState("pending"); setPhase(3); setPlaying(false); }
  function replay() {
    clearTimers(); setState("pending");
    if (reducedMotion) { setPhase(3); setPlaying(false); return; }
    setPlaying(true); setPhase(0);
    timers.current = [
      setTimeout(() => setPhase(1), 400),
      setTimeout(() => setPhase(2), 1300),
      setTimeout(() => { setPhase(3); setPlaying(false); }, 2400),
    ];
  }
  function skip() { clearTimers(); setPhase(3); setPlaying(false); }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % 3 : event.key === "ArrowLeft" ? (index + 2) % 3 : event.key === "Home" ? 0 : event.key === "End" ? 2 : null;
    if (next === null) return;
    event.preventDefault(); select(next); tabs.current[next]?.focus();
  }
  const enter = { opacity: 1, y: 0 };
  const initial = reducedMotion ? false : { opacity: 0, y: 10 };
  const transition = { duration: reducedMotion ? 0 : 0.28 };

  return <div className={styles.demoStage} id="demonstracao">
    <div className={styles.demoCopy}>
      <p className={styles.demoLabel}>Demonstração interativa</p>
      <h2>Uma conversa.<br /><span>Um dia mais leve.</span></h2>
      <p className={styles.demoInstruction}>Escolha um exemplo e veja a LIA organizar.</p>
      <div className={styles.scenarioTabs} role="tablist" aria-label="Exemplos de conversa">
        {scenarios.map((item, index) => <button key={item.name} ref={(element) => { tabs.current[index] = element; }} id={`scenario-${index}`} role="tab" aria-selected={selected === index} aria-controls="conversation-preview" tabIndex={selected === index ? 0 : -1} onClick={() => select(index)} onKeyDown={(event) => navigate(event, index)}><item.icon size={18} aria-hidden="true" />{item.name}</button>)}
      </div>
      <ol className={styles.demoSteps} aria-label="Etapas da demonstração">{["Você pede", "A LIA organiza", "Você segue o dia"].map((label, index) => <li key={label} data-active={phase >= index + 1}><span>0{index + 1}</span><p>{label}</p></li>)}</ol>
      <button className={styles.playDemo} onClick={playing ? skip : replay}>{playing ? <SkipForward size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}{playing ? "Mostrar resultado" : "Ver a LIA em ação"}</button>
    </div>
    <div className={styles.chat} id="conversation-preview" role="tabpanel" aria-labelledby={`scenario-${selected}`} tabIndex={0}>
      <div className={styles.chatHeader}><LiaLogo compact /><div><strong>LIA</strong><span>Demonstração</span></div><span className={styles.chatPresence} aria-hidden="true" /></div>
      <div className={styles.demoChatContent}>
        <AnimatePresence mode="wait" initial={false}>
          <m.div key={selected} className={styles.chatBody} initial={initial} animate={enter} exit={{ opacity: 0 }} transition={transition}>
            <m.div className={styles.userBubble} initial={false} animate={{ opacity: phase >= 1 ? 1 : 0, y: reducedMotion || phase >= 1 ? 0 : 10 }} transition={transition}>{scenario.question}<span className={styles.time}>10:24 <CheckCheck size={14} aria-hidden="true" /></span></m.div>
            {phase < 2 ? <div className={styles.typing} role="status"><span>LIA está digitando</span><i /><i /><i /></div> : <m.div className={styles.assistantBubble} initial={initial} animate={enter} transition={transition}>{scenario.answer}<span className={styles.time}>10:24</span></m.div>}
            <div style={{ visibility: phase >= 3 ? "visible" : "hidden" }} aria-hidden={phase < 3}>
              <div className={styles.chatDivider}><span>{scenario.passage}</span></div>
              <m.div className={styles.reminderBubble} initial={false} animate={{ opacity: phase >= 3 ? 1 : 0, y: reducedMotion || phase >= 3 ? 0 : 10 }} transition={transition}><strong><span aria-hidden="true">{scenario.emoji}</span> {scenario.title}</strong><p>{scenario.detail}</p><span className={styles.time}>{scenario.time}</span></m.div>
              <div className={styles.demoResponse} aria-live="polite" aria-atomic="true">
                {state === "pending" ? <div className={styles.replyButtons}><m.button disabled={phase < 3} whileTap={{ scale: reducedMotion ? 1 : 0.97 }} onClick={() => setState("done")}>{scenario.action} <Check size={16} aria-hidden="true" /></m.button><m.button disabled={phase < 3} whileTap={{ scale: reducedMotion ? 1 : 0.97 }} onClick={() => setState("later")}>{scenario.secondary}</m.button></div> : <m.div className={styles.demoConfirmation} initial={initial} animate={enter} transition={transition}><Check size={19} aria-hidden="true" /><p>{state === "done" ? scenario.success : scenario.other}<small>Demonstração — nenhuma ação real foi executada.</small></p><button onClick={() => setState("pending")} aria-label="Reiniciar demonstração"><RotateCcw size={17} aria-hidden="true" /></button></m.div>}
              </div>
            </div>
          </m.div>
        </AnimatePresence>
      </div>
      <p className={styles.demoDisclaimer}>Exemplo ilustrativo — nenhuma ação real é executada.</p>
    </div>
  </div>;
}
