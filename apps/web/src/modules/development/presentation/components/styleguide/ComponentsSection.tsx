import { useState } from "react";
import {
  Box,
  Button,
  Flex,
  SimpleGrid,
  Stack,
  Text,
  useDisclosure,
} from "@chakra-ui/react";
import { ActionMenu } from "@/shared/components/ui/ActionMenu";
import { ChatAvatar } from "@/shared/components/ui/ChatAvatar";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { EmojiPicker } from "@/shared/components/ui/EmojiPicker";
import { AppDrawer } from "@/shared/components/ui/AppDrawer";
import { CopyField } from "@/shared/components/ui/CopyField";
import { CountBadge } from "@/shared/components/ui/CountBadge";
import { DayRangeCalendar } from "@/shared/components/ui/DayRangeCalendar";
import {
  DataTable,
  type DataTableColumn,
} from "@/shared/components/ui/DataTable";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { FilterMenu } from "@/shared/components/ui/FilterMenu";
import { PageTabs } from "@/shared/components/ui/PageTabs";
import { Panel } from "@/shared/components/ui/Panel";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { StatusBadge } from "@/shared/components/ui/StatusBadge";
import { Tag } from "@/shared/components/ui/Tag";
import { SecretField } from "@/shared/components/forms/SecretField";
import { NumberField } from "@/shared/components/forms/NumberField";
import { TableSkeleton } from "@/shared/components/skeletons/TableSkeleton";
import { ChatListSkeleton } from "@/shared/components/skeletons/ChatListSkeleton";
import { rowMenuPlacement } from "@/shared/utils/menuPlacement";
import {
  FiCode,
  FiFile,
  FiFilm,
  FiHeart,
  FiImage,
  FiInbox,
  FiList,
  FiMessageCircle,
  FiMic,
  FiSettings,
  FiType,
} from "@/shared/components/icons";
import { StyleguideLabel } from "./StyleguideLabel";
import { StyleguideSection } from "./StyleguideSection";

interface DemoDevice {
  id: string;
  name: string;
  type: "WHATSAPP" | "WHATSAPP_OFFICIAL" | "INSTAGRAM";
  status: "success" | "warning" | "error";
  statusLabel: string;
  sent: number;
}

const DEVICES: DemoDevice[] = [
  {
    id: "1",
    name: "Atendimento",
    type: "WHATSAPP_OFFICIAL",
    status: "success",
    statusLabel: "Conectado",
    sent: 1284,
  },
  {
    id: "2",
    name: "Vendas",
    type: "WHATSAPP",
    status: "warning",
    statusLabel: "Reconectar",
    sent: 312,
  },
  {
    id: "3",
    name: "@cuidda",
    type: "INSTAGRAM",
    status: "error",
    statusLabel: "Desconectado",
    sent: 0,
  },
];

const COLUMNS: DataTableColumn<DemoDevice>[] = [
  {
    key: "name",
    header: "Dispositivo",
    width: "minmax(0, 2fr)",
    render: (row) => (
      <Flex align="center" gap={2.5} minW={0}>
        <DeviceTypeIcon type={row.type} />
        <Text truncate fontWeight="500">
          {row.name}
        </Text>
      </Flex>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (row) => (
      <StatusBadge status={row.status} label={row.statusLabel} />
    ),
  },
  {
    key: "sent",
    header: "Enviadas",
    align: "end",
    width: "100px",
    render: (row) => (
      <Text textStyle="numeric">{row.sent.toLocaleString("pt-BR")}</Text>
    ),
  },
];

const GROUPS = [
  {
    key: "WHATSAPP",
    label: "WhatsApp",
    icon: <DeviceTypeIcon type="WHATSAPP" boxSize={3.5} />,
    rows: [...DEVICES, ...DEVICES].map((device, index) => ({
      ...device,
      id: `wa-${index}`,
    })),
  },
  {
    key: "INSTAGRAM",
    label: "Instagram",
    icon: <DeviceTypeIcon type="INSTAGRAM" boxSize={3.5} />,
    rows: DEVICES.slice(2),
  },
];

/** The filters of a page header (`.srch` + `.fbtn`): a short search and a
 *  menu per facet, which names the choice in force. */
function HeaderFilters() {
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState("all");
  const [status, setStatus] = useState("off");
  const [days, setDays] = useState<{ from: string | null; to: string | null }>(
    { from: null, to: null },
  );
  return (
    <Stack gap={3}>
      <StyleguideLabel>Filtros do cabeçalho</StyleguideLabel>
      <Flex gap={2} wrap="wrap" align="center">
        <Flex w="240px">
          <FilterBar
            size="sm"
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Buscar nome ou número"
            searchLabel="Buscar dispositivo"
          />
        </Flex>
        <FilterMenu
          label="Canal"
          value={channel}
          allValue="all"
          onChange={setChannel}
          options={[
            { value: "all", label: "Todos" },
            {
              value: "WHATSAPP",
              label: "WhatsApp",
              icon: <DeviceTypeIcon type="WHATSAPP" />,
            },
            {
              value: "INSTAGRAM",
              label: "Instagram",
              icon: <DeviceTypeIcon type="INSTAGRAM" />,
            },
          ]}
        />
        <FilterMenu
          label="Status"
          value={status}
          allValue="all"
          onChange={setStatus}
          options={[
            { value: "all", label: "Todos" },
            { value: "on", label: "Conectados" },
            { value: "off", label: "Desconectados" },
          ]}
        />
      </Flex>
      <StyleguideLabel>Período (dentro de um menu de filtro)</StyleguideLabel>
      <Box
        w="280px"
        borderWidth="1px"
        borderColor="border.subtle"
        borderRadius="lg"
        pt="2"
      >
        <DayRangeCalendar
          from={days.from}
          to={days.to}
          onChange={(from, to) => setDays({ from: from || null, to: to || null })}
          ariaLabel="Período"
        />
      </Box>
    </Stack>
  );
}

function PillsAndTags() {
  const [tags, setTags] = useState(["Oficial", "QR", "Instagram"]);
  return (
    <Stack gap={3}>
      <StyleguideLabel>Pílulas, tags e contadores</StyleguideLabel>
      <Flex gap={2} wrap="wrap" align="center">
        <StatusBadge status="success" label="Conectado" isLive />
        <StatusBadge status="info" label="Pareando" isPending />
        <StatusBadge status="warning" label="Atenção (violeta)" />
        <StatusBadge status="error" label="Falhou" />
        <StatusBadge status="neutral" label="Sem ponto" hideDot />
      </Flex>
      <Flex gap={2} wrap="wrap" align="center">
        {tags.map((tag) => (
          <Tag
            key={tag}
            onRemove={() =>
              setTags((current) => current.filter((item) => item !== tag))
            }
          >
            {tag}
          </Tag>
        ))}
        <Tag icon={<FiCode />}>sem remoção</Tag>
        <CountBadge count={3} />
        <CountBadge count={128} />
        <CountBadge count={12} variant="subtle" />
      </Flex>
    </Stack>
  );
}

/** Who a conversation is with: initials, a group, no name, both sizes, the
 *  channel's seal; and the list's skeleton. */
function ChatAvatars() {
  return (
    <Stack gap={3}>
      <StyleguideLabel>Avatar de conversa e esqueleto da lista</StyleguideLabel>
      <Flex gap={4} wrap="wrap" align="center">
        <ChatAvatar name="Ana Souza" channel="WHATSAPP" />
        <ChatAvatar
          name="Bruno Lima"
          channel="WHATSAPP_OFFICIAL"
          channelLabel="API oficial · Vendas"
        />
        <ChatAvatar name="loja.centro" channel="INSTAGRAM" />
        <ChatAvatar name="Família" isGroup channel="WHATSAPP" />
        <ChatAvatar name={null} channel="WHATSAPP_OFFICIAL" />
        <ChatAvatar name="Ana Souza" size="sm" />
        <ChatAvatar name="Família" isGroup size="sm" />
        <ChatAvatar name="Ana Souza" size="lg" channel="INSTAGRAM" />
      </Flex>
      <Panel title="Carregando conversas">
        <ChatListSkeleton rows={3} />
      </Panel>
    </Stack>
  );
}

/** The emoji button of a composer: a grid of common emojis, by keyboard
 *  too; and how it looks disabled. */
function EmojiPickers() {
  const [picked, setPicked] = useState("");
  return (
    <Stack gap={3}>
      <StyleguideLabel>Seletor de emoji</StyleguideLabel>
      <Flex gap={3} align="center">
        <EmojiPicker
          label="Emoji"
          onSelect={(emoji) => setPicked(picked + emoji)}
        />
        <EmojiPicker
          label="Emoji (desativado)"
          onSelect={() => undefined}
          isDisabled
        />
        <Text fontSize="sm" color="text.secondary" minH="5">
          {picked}
        </Text>
      </Flex>
    </Stack>
  );
}

function Switches() {
  const [mode, setMode] = useState<"reply" | "comment" | "note">("reply");
  const [range, setRange] = useState<"7d" | "30d" | "90d">("7d");
  const [kind, setKind] = useState("text");
  const [size, setSize] = useState("md");
  const [tab, setTab] = useState("overview");
  return (
    <Stack gap={4}>
      <StyleguideLabel>Controle segmentado e abas</StyleguideLabel>
      <Flex gap={3} wrap="wrap" align="center">
        <SegmentedControl
          ariaLabel="Modo de resposta"
          value={mode}
          onChange={setMode}
          options={[
            { value: "reply", label: "Resposta", icon: <FiMessageCircle /> },
            { value: "comment", label: "Comentário" },
            { value: "note", label: "Nota", disabled: true },
          ]}
        />
        <SegmentedControl
          ariaLabel="Período"
          value={range}
          onChange={setRange}
          options={[
            { value: "7d", label: "7 dias" },
            { value: "30d", label: "30 dias" },
            { value: "90d", label: "90 dias" },
          ]}
        />
      </Flex>
      <Box maxW="352px">
        <SegmentedControl
          variant="grid"
          ariaLabel="Tipo de envio"
          value={kind}
          onChange={setKind}
          options={[
            { value: "text", label: "Texto", icon: <FiType /> },
            { value: "image", label: "Imagem", icon: <FiImage /> },
            { value: "audio", label: "Áudio", icon: <FiMic /> },
            { value: "video", label: "Vídeo", icon: <FiFilm /> },
            { value: "document", label: "Documento", icon: <FiFile /> },
            {
              value: "heart",
              label: "Coração",
              icon: <FiHeart />,
              disabled: true,
            },
          ]}
        />
      </Box>
      <SegmentedControl
        variant="card"
        ariaLabel="Tamanho do texto"
        value={size}
        onChange={setSize}
        options={[
          {
            value: "sm",
            label: "Pequeno",
            description: "Mais conteúdo na tela",
          },
          { value: "md", label: "Médio", description: "Recomendado" },
          {
            value: "lg",
            label: "Grande",
            description: "Leitura mais confortável",
          },
        ]}
      />
      <PageTabs
        ariaLabel="Seções do dispositivo"
        value={tab}
        onChange={setTab}
        px={0}
        items={[
          { value: "overview", label: "Visão geral", icon: <FiInbox /> },
          { value: "logs", label: "Registros", icon: <FiList />, count: 24 },
          {
            value: "webhooks",
            label: "Webhooks",
            hasAlert: true,
            alertLabel: "Um webhook falhou",
          },
          {
            value: "settings",
            label: "Ajustes",
            icon: <FiSettings />,
            disabled: true,
          },
        ]}
      >
        <Text color="text.secondary" pt={3}>
          Conteúdo da aba “{tab}”.
        </Text>
      </PageTabs>
    </Stack>
  );
}

function FieldsAndValues() {
  const [secret, setSecret] = useState("whsec_9f2c41aa07d3");
  const [count, setCount] = useState(3);
  return (
    <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
      <Stack gap={3}>
        <CopyField
          label="URL do webhook"
          value="https://api.pingo.dev/webhooks/abc123"
          copyLabel="Copiar URL"
        />
        <Flex gap={2} align="center">
          <StyleguideLabel>Em uma linha:</StyleguideLabel>
          <CopyField
            size="sm"
            value="pgo_ab12cd34"
            displayValue="pgo_ab12…cd34"
            copyLabel="Copiar token"
          />
        </Flex>
      </Stack>
      <Stack gap={3}>
        <SecretField
          label="Segredo do webhook"
          value={secret}
          onChange={setSecret}
          helperText="Assina cada envio."
        />
        <NumberField
          label="Tentativas (passo numérico)"
          value={count}
          onChange={setCount}
          min={0}
          max={10}
        />
      </Stack>
    </SimpleGrid>
  );
}

/**
 * The base components of the prototype that the first sections do not show:
 * pill, tag, counter, segmented control, tabs, panel, table with a fixed
 * header, copy and secret fields, the numeric stepper, the drawer and the
 * table skeleton.
 */
export function ComponentsSection() {
  const drawer = useDisclosure();
  const [selected, setSelected] = useState<string | null>("1");

  return (
    <StyleguideSection id="components" title="Componentes base">
      <Stack gap={8}>
        <PillsAndTags />
        <ChatAvatars />
        <EmojiPickers />
        <Switches />
        <FieldsAndValues />
        <HeaderFilters />
        <Stack gap={3}>
          <StyleguideLabel>
            Painel com tabela (cabeçalho fixo) e esqueleto
          </StyleguideLabel>
          <SimpleGrid columns={{ base: 1, lg: 2 }} gap={4}>
            <Panel
              title="Dispositivos"
              description="Os números e contas conectados."
              actions={
                <Button size="xs" variant="outline" onClick={drawer.onOpen}>
                  Abrir gaveta
                </Button>
              }
            >
              <DataTable
                ariaLabel="Dispositivos"
                columns={COLUMNS}
                rows={DEVICES}
                getRowId={(row) => row.id}
                selectedId={selected}
                onRowClick={(row) => setSelected(row.id)}
                footer={
                  <Text
                    py="3"
                    textAlign="center"
                    fontSize="xs"
                    color="text.muted"
                  >
                    Rodapé: carregar mais ao rolar
                  </Text>
                }
              />
            </Panel>
            <Panel title="Carregando">
              <TableSkeleton rows={3} />
            </Panel>
          </SimpleGrid>
          <Panel title="Por tipo, com menu por linha">
            <DataTable
              ariaLabel="Dispositivos por tipo"
              columns={COLUMNS}
              rows={DEVICES}
              getRowId={(row) => row.id}
              rowHeight="64px"
              groups={GROUPS}
              renderRowActions={(row) => {
                const run = GROUPS.find((group) => group.rows.includes(row));
                const rows = run?.rows ?? [];
                return (
                  <ActionMenu
                    triggerLabel={`Ações de ${row.name}`}
                    // The last two rows of a run open upward.
                    placement={rowMenuPlacement(rows.indexOf(row), rows.length)}
                    items={[
                      { label: "Editar", onClick: () => undefined },
                      {
                        label: "Excluir",
                        onClick: () => undefined,
                        isDanger: true,
                      },
                    ]}
                  />
                );
              }}
            />
          </Panel>
          <Panel title="Vazio">
            <DataTable
              ariaLabel="Sem itens"
              columns={COLUMNS}
              rows={[]}
              getRowId={(row) => row.id}
              empty={
                <EmptyState
                  title="Nenhum dispositivo"
                  description="Conecte o primeiro número."
                  size="sm"
                />
              }
            />
          </Panel>
        </Stack>
      </Stack>
      <AppDrawer
        isOpen={drawer.open}
        onClose={drawer.onClose}
        title="Detalhes"
        footer={
          <Button size="sm" variant="outline" onClick={drawer.onClose}>
            Fechar
          </Button>
        }
      >
        <Text color="text.secondary">
          Uma gaveta à direita, com fundo escurecido e foco preso.
        </Text>
      </AppDrawer>
    </StyleguideSection>
  );
}
