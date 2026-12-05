import Foundation

struct AIConfig: Codable {
    var enabled: Bool = false
    var baseURL: String = "https://api.openai.com/v1"
    var model: String = "gpt-4o-mini"
    var apiKey: String = ""
}

final class AIConfigStore {
    private let fileURL: URL
    private(set) var config: AIConfig

    init(directoryURL: URL) {
        fileURL = directoryURL.appendingPathComponent("ai_config.json")
        if let data = try? Data(contentsOf: fileURL),
           let value = try? JSONDecoder().decode(AIConfig.self, from: data) {
            config = value
        } else {
            config = AIConfig()
        }
    }

    func update(_ value: AIConfig) {
        config = value
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            let data = try encoder.encode(config)
            try data.write(to: fileURL, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fileURL.path)
        } catch {
            NSLog("Shiji: failed to save AI config: \(error)")
        }
    }
}

struct AIClassifyRequest {
    let id: String
    let appName: String
    let title: String
    let categoryHint: String
}

struct AIClassifyResult {
    let id: String
    let category: String
    let label: String
    let confidence: Double
}

/// OpenAI-compatible chat completion client. Keys stay on this Mac.
final class AIClassifier {
    enum AIError: LocalizedError {
        case disabled
        case invalidURL
        case noKey
        case badResponse(String)

        var errorDescription: String? {
            switch self {
            case .disabled: return "AI 分类未开启"
            case .invalidURL: return "API Base URL 不正确"
            case .noKey: return "请先填写 API Key"
            case .badResponse(let message): return message
            }
        }
    }

    static let categories = ["study", "work", "communicate", "leisure", "life", "exercise", "rest", "sleep"]

    static func classify(requests: [AIClassifyRequest],
                         intent: String?,
                         config: AIConfig,
                         completion: @escaping (Result<[AIClassifyResult], Error>) -> Void) {
        guard config.enabled else {
            completion(.failure(AIError.disabled)); return
        }
        guard !config.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            completion(.failure(AIError.noKey)); return
        }
        guard var base = URL(string: config.baseURL.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            completion(.failure(AIError.invalidURL)); return
        }
        if !base.path.hasSuffix("/chat/completions") {
            base = base.appendingPathComponent("chat/completions")
        }
        guard !requests.isEmpty else {
            completion(.success([])); return
        }

        let prompt = """
        你是时间记录 App 的语义分类器。请对每个使用片段判断类别，只输出 JSON 数组，不要 markdown。
        类别只能是：study（学习）、work（工作）、leisure（娱乐）、communicate（沟通社交）、life（生活）、exercise（运动）、rest（休息）、sleep（睡眠）。
        输入是 App 名与窗口标题；标题可能包含视频/网页内容。若信息不足，给较低 confidence。
        用户此刻的番茄意图（可能为空）：\(intent ?? "无")
        输入：
        \(requests.map { "- id=\($0.id) | app=\($0.appName) | title=\($0.title)" }.joined(separator: "\n"))
        输出格式：
        [{"id":"...","category":"study","label":"在做什么（12字内）","confidence":0.0}]
        """

        let body: [String: Any] = [
            "model": config.model,
            "temperature": 0.1,
            "messages": [
                ["role": "system", "content": "你只输出合法 JSON 数组。"],
                ["role": "user", "content": prompt]
            ]
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: body) else {
            completion(.failure(AIError.badResponse("无法构造请求"))); return
        }

        var request = URLRequest(url: base)
        request.httpMethod = "POST"
        request.timeoutInterval = 40
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(config.apiKey)", forHTTPHeaderField: "Authorization")
        request.httpBody = data

        URLSession.shared.dataTask(with: request) { data, response, error in
            if let error {
                DispatchQueue.main.async { completion(.failure(error)) }
                return
            }
            guard let http = response as? HTTPURLResponse else {
                DispatchQueue.main.async { completion(.failure(AIError.badResponse("没有 HTTP 响应"))) }
                return
            }
            guard let data else {
                DispatchQueue.main.async { completion(.failure(AIError.badResponse("响应为空"))) }
                return
            }
            if !(200...299).contains(http.statusCode) {
                let text = String(data: data, encoding: .utf8) ?? ""
                DispatchQueue.main.async {
                    completion(.failure(AIError.badResponse("HTTP \(http.statusCode)：\(String(text.prefix(180)))")))
                }
                return
            }
            do {
                let root = try JSONSerialization.jsonObject(with: data) as? [String: Any]
                let choices = root?["choices"] as? [[String: Any]]
                let message = choices?.first?["message"] as? [String: Any]
                let content = message?["content"] as? String ?? ""
                let results = parse(content: content)
                DispatchQueue.main.async { completion(.success(results)) }
            } catch {
                DispatchQueue.main.async { completion(.failure(error)) }
            }
        }.resume()
    }

    private static func parse(content: String) -> [AIClassifyResult] {
        var text = content.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.hasPrefix("```") {
            text = text.replacingOccurrences(of: "```json", with: "")
                .replacingOccurrences(of: "```", with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let start = text.firstIndex(of: "[")
        let end = text.lastIndex(of: "]")
        if let start, let end, start < end {
            text = String(text[start...end])
        }
        guard let data = text.data(using: .utf8),
              let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return list.compactMap { item in
            guard let id = item["id"] as? String,
                  var category = item["category"] as? String,
                  categories.contains(category) else { return nil }
            if category == "social" { category = "communicate" }
            if category == "entertainment" { category = "leisure" }
            return AIClassifyResult(
                id: id,
                category: category,
                label: item["label"] as? String ?? category,
                confidence: (item["confidence"] as? NSNumber)?.doubleValue ?? 0.5
            )
        }
    }
}
