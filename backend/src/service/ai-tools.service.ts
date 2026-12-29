import { getOwnedWorkspaceId } from "../respository/auth.repository";
import { findFilesByWorkspace } from "../respository/file.repository";
import { listTeamFiles, listTeamsForUser, searchTeamFileSnippets } from "../respository/team.repository";
import { getAccessibleWorkspaces } from "../respository/workspace.repository";
import { searchWorkspaceContent } from "./search.service";

type Place = { id: string; name: string; type: "my_workspace" | "shared_workspace" | "team"; owner: string };
type PlaceFile = { id: string; name: string; type: string };

class PlaceNotFoundError extends Error {}

// Gửi cho AI nhiều quá thì tốn tiền, nên chỉ đưa bấy nhiêu tên file và bấy nhiêu kết quả tìm mỗi nơi
const maxFileNames = 100;
const maxMatchesPerPlace = 10;

// Những nơi người này được xem: workspace của họ, workspace được chia sẻ, các nhóm
export async function listPlaces(userId: string): Promise<Place[]> {
  const [myWorkspaceId, sharedWorkspaces, teams] = await Promise.all([
    getOwnedWorkspaceId(userId), getAccessibleWorkspaces(userId), listTeamsForUser(userId),
  ]);
  return [
    { id: myWorkspaceId, name: "My Workspace", type: "my_workspace", owner: "me" },
    ...sharedWorkspaces.map((workspace): Place => ({ id: workspace.id, name: workspace.name, type: "shared_workspace", owner: workspace.owner_name })),
    ...teams.map((team): Place => ({ id: team.id, name: team.name, type: "team", owner: team.role === "owner" ? "me" : "another member" })),
  ];
}

// Có placeId thì chỉ lấy nơi đó, không thì lấy hết
// Luôn chọn từ listPlaces, nên AI đưa id của nơi không được xem thì báo lỗi
async function choosePlaces(userId: string, placeId?: string): Promise<Place[]> {
  const places = await listPlaces(userId);
  if (!placeId) return places;
  const place = places.find((item) => item.id === placeId);
  if (!place) throw new PlaceNotFoundError("Place not found.");
  return [place];
}

// Các file được xem ở một nơi; workspace của người khác thì chỉ có file public
async function filesIn(place: Place): Promise<PlaceFile[]> {
  if (place.type === "team") {
    return (await listTeamFiles(place.id)).map((file) => ({ id: file.id, name: file.name, type: file.file_type }));
  }
  return (await findFilesByWorkspace(place.id))
    .filter((file) => place.type === "my_workspace" || file.visibility === "public")
    .map((file) => ({ id: file.id, name: file.name, type: file.file_type }));
}

// Tên để AI phân biệt các nơi, vì workspace của ai cũng tên là My Workspace
const placeLabel = (place: Place) => (place.type === "shared_workspace" ? `${place.name} (${place.owner})` : place.name);

// Đếm và liệt kê file, lọc được theo nơi và theo loại như pdf, docx
// total luôn là số thật, kể cả khi danh sách tên bị cắt bớt
export async function listFiles(userId: string, placeId?: string, fileType?: string) {
  const places = await choosePlaces(userId, placeId);
  const type = fileType?.trim().toLowerCase().replace(/^\./, "");
  const lists = await Promise.all(places.map(async (place) =>
    (await filesIn(place))
      .filter((file) => !type || file.type === type || file.name.toLowerCase().endsWith(`.${type}`))
      .map((file) => ({ name: file.name, place: placeLabel(place) })),
  ));
  const files = lists.flat();
  return { total: files.length, files: files.slice(0, maxFileNames) };
}

// Tìm từ khóa trong nội dung file, mỗi file một kết quả kèm đoạn trích
export async function searchContent(userId: string, query: string, placeId?: string) {
  if (!query.trim()) return [];
  const places = await choosePlaces(userId, placeId);
  const lists = await Promise.all(places.map(async (place) => {
    const matches = await searchIn(userId, place, query.trim());
    return matches.slice(0, maxMatchesPerPlace).map((match) => ({ ...match, place: placeLabel(place) }));
  }));
  return lists.flat();
}

// Tìm trong một nơi; nhóm và workspace lưu nội dung ở hai bảng khác nhau nên tìm bằng hai hàm khác nhau
async function searchIn(userId: string, place: Place, query: string): Promise<{ name: string; snippet: string }[]> {
  if (place.type === "team") return searchTeamFileSnippets(place.id, query);
  const [matches, files] = await Promise.all([searchWorkspaceContent(userId, place.id, query), filesIn(place)]);
  // Kết quả tìm chỉ có id file, nên tra tên theo id
  const names = new Map(files.map((file) => [file.id, file.name]));
  return matches.map((match) => ({ name: names.get(match.fileId) ?? "Unknown file", snippet: match.snippet }));
}

const placeIdParameter = {
  type: "string",
  description: "The id of one place, taken from list_places. Leave it out to cover every place.",
};

// Bản mô tả các hàm gửi cho AI; AI chỉ đọc phần này để chọn hàm, không thấy code bên trên
// Không có userId ở đây, vì người hỏi là ai do server quyết định, không phải AI
export const tools = [
  {
    type: "function",
    function: {
      name: "list_places",
      description:
        "List every place the user can open: their own workspace, workspaces other people shared with them, and their teams. " +
        "Use it when the user asks which workspaces or teams they have, or to find the id of a place they mention by name or by its owner.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description:
        "Count and list files by name. Use it for questions such as how many files there are, which files a place holds, or whether a file exists. " +
        "total is the real number of files; the list of names may be shorter. It does not read what is inside the files.",
      parameters: {
        type: "object",
        properties: {
          placeId: placeIdParameter,
          fileType: { type: "string", description: "A file extension such as pdf, docx or xlsx. Leave it out for every type." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_content",
      description:
        "Search for words inside the files. Use it when the user asks what their files say about something, or which file mentions something. " +
        "Returns the file name, a short excerpt and the place, not the whole file.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "One to three key words, in the language the files are likely written in. Not a full question." },
          placeId: placeIdParameter,
        },
        required: ["query"],
      },
    },
  },
];

// AI có thể đưa sai kiểu hoặc chuỗi rỗng, khi đó coi như không đưa
const optionalText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

// Chạy hàm AI chọn; args là chuỗi JSON đúng như OpenAI gửi về
// Lỗi cũng trả về dạng chuỗi JSON để AI đọc được và thử cách khác
export async function runTool(userId: string, name: string, args: string): Promise<string> {
  try {
    const input = (JSON.parse(args || "{}") ?? {}) as Record<string, unknown>;
    const placeId = optionalText(input.placeId);
    switch (name) {
      case "list_places":
        return JSON.stringify(await listPlaces(userId));
      case "list_files":
        return JSON.stringify(await listFiles(userId, placeId, optionalText(input.fileType)));
      case "search_content": {
        const query = optionalText(input.query);
        if (!query) return JSON.stringify({ error: "query is required." });
        return JSON.stringify(await searchContent(userId, query, placeId));
      }
      default:
        return JSON.stringify({ error: `There is no tool named ${name}.` });
    }
  } catch (error) {
    if (error instanceof PlaceNotFoundError) return JSON.stringify({ error: "Place not found. Call list_places to get the right id." });
    // Lỗi khác thì ghi ra console, chỉ báo chung chung cho AI để không lộ chi tiết bên trong
    console.error(`Tool ${name} failed:`, error);
    return JSON.stringify({ error: "This tool failed." });
  }
}
