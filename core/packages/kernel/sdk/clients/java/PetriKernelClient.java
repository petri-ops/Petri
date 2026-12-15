import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Petri Kernel SDK protocol v1 薄 client（Java stdlib，零第三方依赖）。
 * 通过 Node CLI 的 --protocol JSON-lines 模式通信；request 返回原始响应 JSON 行。
 */
public class PetriKernelClient {
  private final String node;
  private final String cliPath;
  private final List<String> cliArgs;
  private int sequence = 0;

  public PetriKernelClient(String node, String cliPath, List<String> cliArgs) {
    this.node = node;
    this.cliPath = cliPath;
    this.cliArgs = cliArgs == null ? new ArrayList<>() : new ArrayList<>(cliArgs);
  }

  public String request(String kind, String payloadJson) throws IOException, InterruptedException {
    sequence += 1;
    String id = "java_req_" + sequence;
    String request = "{\"protocolVersion\":1,\"id\":\"" + id + "\",\"kind\":\"" + kind + "\",\"payload\":" + payloadJson + "}";
    List<String> command = new ArrayList<>();
    command.add(node);
    command.add(cliPath);
    command.add("--protocol");
    command.addAll(cliArgs);
    Process process = new ProcessBuilder(command).start();
    process.getOutputStream().write((request + "\n").getBytes(StandardCharsets.UTF_8));
    process.getOutputStream().flush();
    process.getOutputStream().close();
    StringBuilder stderr = new StringBuilder();
    Thread errReader = new Thread(() -> {
      try (BufferedReader err = new BufferedReader(new InputStreamReader(process.getErrorStream(), StandardCharsets.UTF_8))) {
        String line;
        while ((line = err.readLine()) != null) stderr.append(line).append("\n");
      } catch (IOException ignored) {
        // 诊断读取失败不覆盖主响应错误
      }
    });
    errReader.start();
    String last = "";
    try (BufferedReader out = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
      String line;
      while ((line = out.readLine()) != null) {
        if (!line.trim().isEmpty()) last = line.trim();
      }
    }
    boolean finished = process.waitFor(30, TimeUnit.SECONDS);
    if (!finished) {
      process.destroyForcibly();
      throw new IOException("protocol request timeout");
    }
    errReader.join(1000);
    if (last.isEmpty()) throw new IOException("empty protocol response: " + stderr.toString().trim());
    return last;
  }

  public String describe() throws IOException, InterruptedException {
    return request("describe", "{}");
  }

  public String runTask(String taskJson) throws IOException, InterruptedException {
    return request("run_task", "{\"task\":" + taskJson + "}");
  }
}
