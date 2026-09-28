"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { Bell, CalendarDays, CheckCheck, ChevronRight, ListChecks, Menu, UserRound, X } from "lucide-react";
import { useMotionValueEvent, useScroll } from "motion/react";
import * as m from "motion/react-m";
import { LiaLogo } from "@/components/brand/lia-logo";
import styles from "./landing.module.css";
export { ReminderDemo } from "./conversation-demo";

const navigation = [{ href: "#como-funciona", text: "Como funciona" }, { href: "#recursos", text: "Recursos" }, { href: "#briefings", text: "Briefings" }, { href: "#assinatura", text: "Planos" }];
export function LandingHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { scrollY, scrollYProgress } = useScroll();
  useMotionValueEvent(scrollY, "change", (value) => setScrolled(value > 24));
  const toggle = useRef<HTMLButtonElement>(null);
  return <header className={styles.header} data-scrolled={scrolled} onKeyDown={(event) => { if (event.key === "Escape") { setOpen(false); toggle.current?.focus(); } }}><m.div className={styles.scrollProgress} style={{ scaleX: scrollYProgress }} aria-hidden="true" /><div className={styles.container}>
    <Link href="/" aria-label="LIA — início"><LiaLogo /></Link>
    <nav className={styles.desktopNav} aria-label="Navegação principal">{navigation.map((item) => <a href={item.href} key={item.href}>{item.text}</a>)}</nav>
    <div className={styles.headerActions}><Link className={styles.loginLink} href="/app/login">Entrar</Link><Link className={styles.primaryButton} href="/app/register">Quero minha LIA</Link></div>
    <button ref={toggle} className={styles.menuToggle} aria-label={open ? "Fechar menu" : "Abrir menu"} aria-expanded={open} aria-controls="landing-menu" onClick={() => setOpen(!open)}>{open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}</button>
  </div>{open ? <nav id="landing-menu" className={styles.mobileNav} aria-label="Navegação móvel">{navigation.map((item) => <a href={item.href} key={item.href} onClick={() => setOpen(false)}>{item.text}</a>)}<Link href="/app/login">Entrar na minha conta</Link></nav> : null}</header>;
}

const features = [
  { title: "Agenda sem complicação", description: "Consulte, adicione e reorganize seus compromissos, diretamente no Telegram.", question: "Lia, o que tenho para hoje?", heading: "Seu dia, com mais clareza", subtitle: "Quinta-feira, 15 de outubro", icon: CalendarDays, rows: [["09:00", "Reunião com a equipe"], ["12:00", "Pausa para almoçar"], ["16:00", "Enviar proposta"]] },
  { title: "Lembretes que acompanham", description: "Crie avisos únicos ou recorrentes. Confirme quando concluir ou adie quando precisar.", question: "Lia, me lembra amanhã às 14h de ir ao médico.", heading: "Você não perde a hora", subtitle: "Sexta-feira, 16 de outubro", icon: Bell, rows: [["13:30", "Hora de ir ao médico"], ["14:00", "Consulta médica"], ["14:50", "Confirmar retorno"]] },
  { title: "Tarefas fora da cabeça", description: "Anote o que precisa fazer, acompanhe prioridades e marque suas tarefas como concluídas.", question: "Lia, adiciona revisar a proposta e enviar o relatório nas minhas tarefas.", heading: "Tudo no seu lugar", subtitle: "Suas tarefas, organizadas", icon: ListChecks, rows: [["01", "Revisar a proposta"], ["02", "Enviar o relatório"], ["03", "Preparar a reunião de amanhã"]] },
  { title: "Uma memória só sua", description: "Seu histórico e suas preferências ajudam a LIA a dar continuidade às conversas.", question: "Lia, prefiro respostas curtas. Lembra disso para mim?", heading: "Uma assistente que te conhece", subtitle: "Contexto exclusivo da sua conta", icon: UserRound, rows: [["Estilo", "Respostas curtas e objetivas"], ["Fuso", "Horário de Brasília"], ["Rotina", "Seu histórico na conversa"]] },
];
export function FeatureDemo() {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const feature = features[selected]; const Icon = feature.icon;
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = features.length - 1;
    const next = event.key === "ArrowDown" ? (index + 1) % features.length : event.key === "ArrowUp" ? (index + last) % features.length : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault(); setSelected(next); tabs.current[next]?.focus();
  }
  return <section id="recursos" data-reveal className={`${styles.container} ${styles.featureSection}`} aria-labelledby="features-title"><div className={styles.featureGrid}><div><h2 id="features-title">Uma ajuda de verdade.<br />No ritmo da sua vida.</h2><div className={styles.featureTabs} role="tablist" aria-label="Recursos da LIA" aria-orientation="vertical">{features.map((item, index) => { const TabIcon = item.icon; return <button key={item.title} id={`feature-${index}`} role="tab" aria-selected={selected === index} aria-controls="feature-preview" tabIndex={selected === index ? 0 : -1} onClick={() => setSelected(index)} onKeyDown={(event) => navigate(event, index)} ref={(element) => { tabs.current[index] = element; }}><span className={styles.tabIcon}><TabIcon size={23} strokeWidth={1.7} aria-hidden="true" /></span><strong>{item.title}</strong><ChevronRight className={styles.tabChevron} size={18} aria-hidden="true" /></button>; })}</div><p className={styles.featureDescription}>{feature.description}</p></div>
    <div className={styles.featurePreview} id="feature-preview" role="tabpanel" aria-labelledby={`feature-${selected}`} tabIndex={0}><div className={styles.previewFrame}><div className={styles.chatHeader}><LiaLogo compact /><div><strong>LIA</strong><span>sua assistente no Telegram</span></div></div><div className={styles.previewBody} key={selected}><p className={styles.previewQuestion}>{feature.question}<CheckCheck size={16} aria-hidden="true" /></p><div className={styles.agendaPreview}><div className={styles.agendaHeading}><span><Icon size={24} aria-hidden="true" /></span><div><h3>{feature.heading}</h3><p>{feature.subtitle}</p></div></div><ul>{feature.rows.map(([time, title]) => <li key={title}><i aria-hidden="true" /><span>{time}</span><strong>{title}</strong></li>)}</ul></div><p className={styles.previewFootnote}>Mais clareza para decidir o próximo passo.</p></div></div><p className={styles.exampleNote}>Exemplo ilustrativo</p></div>
  </div></section>;
}
