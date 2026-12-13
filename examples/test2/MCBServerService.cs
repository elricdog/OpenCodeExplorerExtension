using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.Remoting.Channels;
using System.ServiceModel;
using System.Runtime.Remoting;
using System.Net;
using System.IO.Ports;
using System.ServiceModel.Description;
using SOJA.Abstract;
using SOJA.Common;
using SOJA.Interfaces;
using SOJA.Utils;
using CCM.Interficies;
using CCM.Tickets;
using CCM.Protocols;
using Microsoft.Win32;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UtilsCSharp;

namespace CCM.MCBServer
{
    public sealed class MCBServerService : CServiceZeroProviders, IMCBServerService, ICCMProtocol, IEnableState, IActiveState
    {
        #region Constants

        public const string DefaultServiceUrl = "https://localhost";
        public const int DefaultServicePort = 24388;

        private const string CertificateResourcePfx = "CCM.MCBServer.SSL.mcbserver.pfx";
        private const string CertificateResourceCer = "CCM.MCBServer.SSL.mcbserver.cer";
        private const string CertificatePassword = "mcbserver";
        // Fixed AppId that identifies MCBServer's SSL binding in http.sys
        private const string SslBindingAppId = "{8e84ed5b-b385-4f75-9a56-243040de5ee5}";
        private const string SchannelTls12ServerKey = @"SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.2\Server";
        private const string AuthenticationRealm = "MCBServer";
        private const int MaxLastConnections = 100;

        // Retried requests with an already processed terminal/id_mov get the original ticket instead of a new one
        private bool EnableDuplicateRequestProtection = true;
        private const int MaxProcessedRequests = 256;

        // importe must be YYY or YYY.XX, always with '.' as decimal separator
        private static readonly Regex ImporteRegex = new Regex(@"^[0-9]{1,15}(\.[0-9]{1,2})?\z", RegexOptions.Compiled);

        private const int MaxRequestBodyLength = 65536;

        #endregion

        #region Variables

        bool mEnabled;
        bool mActived;
        string mUrl;
        int mPort;
        string mUser;
        string mPassword;
        string mCertificatePassword;

        bool _lazyFinish;
        HttpListener _listener;

        readonly Queue<string> _lastConnections = new Queue<string>();

        readonly Dictionary<string, ProcessedRequest> _processedRequests = new Dictionary<string, ProcessedRequest>();
        readonly Queue<string> _processedRequestsOrder = new Queue<string>();

        #endregion

        #region CServiceZeroProviders Members

        protected override void Init()
        {
            base.Init();

            bool useConfig = (Root.ConfigService != null) && Root.ConfigService.CheckConfigs(false);
            if (useConfig)
            {
                mEnabled = Root.ConfigService.GetBool("MCBServer.Enabled");
            }
            else
            {
                mEnabled = Root.SettingsService.GetBool("MCBServerService.Enabled", false);
            }
            CheckExtraFeatures(useConfig);

            // Disable MCBServer in free play mode
            if (Root.GameService.FreePlay)
            {
                mEnabled = false;
            }

            if (mEnabled)
            {
                try
                {
                    if ((Root.ConfigService != null) && Root.ConfigService.CheckConfigs(false))
                    {
                        mUrl = Root.ConfigService.GetString("MCBServer.URL");
                        mPort = Root.ConfigService.GetInt("MCBServer.Port");
                        mUser = Root.ConfigService.GetString("MCBServer.User");
                        mPassword = Root.ConfigService.GetString("MCBServer.Password");
                        mCertificatePassword = Root.ConfigService.GetString("MCBServer.CertificatePassword");

                        EnableDuplicateRequestProtection = Root.ConfigService.GetBool("MCBServer.EnableDuplicateRequestProtection");
                    }
                    else
                    {
                        mUrl = Root.SettingsService.GetString("MCBServerService.URL", DefaultServiceUrl);
                        mPort = Root.SettingsService.GetInt("MCBServerService.Port", DefaultServicePort);
                        mUser = Root.SettingsService.GetString("MCBServerService.User");
                        mPassword = Root.SettingsService.GetString("MCBServerService.Password");
                        mCertificatePassword = Root.SettingsService.GetString("MCBServerService.CertificatePassword");

                        EnableDuplicateRequestProtection = Root.SettingsService.GetBool("MCBServerService.EnableDuplicateRequestProtection");
                    }

                    _lazyFinish = false;

                    Root.LogService.Log("MCBServerService: Start server at " + mUrl + ":" + mPort);

                    string prefix;
                    if (String.IsNullOrEmpty(mUrl))
                    {
                        prefix = "https://*:" + mPort + "/";
                    }
                    else
                    {
                        prefix = mUrl + ":" + mPort + "/";
                    }

                    if (prefix.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    {
                        EnsureSslRegistration(prefix, mPort);
                    }

                    _listener = new HttpListener();
                    _listener.Prefixes.Add(prefix);
                    if (IsBasicAuthenticationRequired())
                    {
                        // Requests without credentials are answered with 401 by HttpListener itself
                        _listener.AuthenticationSchemes = AuthenticationSchemes.Basic;
                        _listener.Realm = AuthenticationRealm;
                        Root.LogService.Log("MCBServerService: Basic authentication enabled for user " + mUser);
                    }
                    else
                    {
                        _listener.AuthenticationSchemes = AuthenticationSchemes.Anonymous;
                    }

                    Root.LogService.Log("MCBServerService: Listening...");

                    _listener.Start();

                    Root.LogService.Log("MCBServerService: Begin accept connections");

                    _listener.BeginGetContext(AcceptClient, _listener);
                    mEnabled = true;

                    Root.GameService.OnShutdownGame += new GameEventHandler(GameService_OnShutdownGame);
                    Root.GameService.OnStartUpGame += new GameEventHandler(GameService_OnStartUpGame);
                }
                catch (Exception ex)
                {
                    mEnabled = false;

                    Root.LogService.Error("MCBServerService: ERROR at Init: " + ex.Message);
                    Root.ErrorService.SetError("MCBSERVER-001", ex.Message);
                }
            }
        }

        protected override void Close()
        {
            if (mEnabled)
            {
                try
                {
                    _lazyFinish = true;

                    Root.LogService.Log("MCBServerService: Stop server");

                    Root.GameService.OnShutdownGame -= new GameEventHandler(GameService_OnShutdownGame);
                    Root.GameService.OnStartUpGame -= new GameEventHandler(GameService_OnStartUpGame);

                    _listener.Stop();
                    _listener = null;
                }
                catch (Exception ex)
                {
                    Root.LogService.Error("MCBServerService: ERROR at Close: " + ex.Message);
                }
            }

            base.Close();
        }

        #endregion

        #region IEnableState Members

        public void Enable()
        {
            mEnabled = true;
        }

        public void Disable()
        {
            mEnabled = false;
        }

        public bool IsEnabled()
        {
            return IsInitialized() && mEnabled;
        }

        #endregion

        #region IActiveState Members

        public void Active()
        {
            if (IsEnabled())
            {
                mActived = true;
            }
        }

        public void Deactive()
        {
            if (IsEnabled())
            {
                mActived = false;
            }
        }

        public bool IsActived()
        {
            return IsEnabled() && mActived;
        }

        #endregion

        #region Members (Public)

        public string GetLastConnectionsInformation()
        {
            lock (_lastConnections)
            {
                return String.Join("\r\n", _lastConnections.ToArray());
            }
        }

        #endregion

        #region Members

        private void CheckExtraFeatures(bool useConfig)
        {
            // Is it enabled?
            if (useConfig)
            {
                mEnabled = Root.ConfigService.GetBool("MCBServer.Enabled");
                if (mEnabled)
                {
                    if (Root.GameService.CheckIfExtraFeatureEnabled("ExtraFeatures.Enabled.CCM-MCBServer", String.Empty, false))
                    {
                        // Extra feature enables MCBServer
                    }
                    else
                    {
                        if (!Root.GameService.TryResolveExtraFeaturesLicense("ExtraFeatures.Enabled.CCM-MCBServer"))
                        {
                            mEnabled = false;
                            string code = Root.GameService.GetExtraFeaturesCodeString("ExtraFeatures.Enabled.CCM-MCBServer");
                            Root.ErrorService.SetError("MCBSERVER-001", "Extra feature disabled" + code);
                        }
                    }
                }
            }
            else
            {
                mEnabled = Root.SettingsService.GetBool("MCBServerService.Enabled", false);
            }
        }

        private void AcceptClient(IAsyncResult ar)
        {
            if (_lazyFinish) return;

            HttpListener listener = (HttpListener)ar.AsyncState;
            HttpListenerContext context = listener.EndGetContext(ar);

            string remoteEndPointString = context.Request.RemoteEndPoint.ToString();
            Root.LogService.Warning("MCBServerService: New client: " + remoteEndPointString);

            ThreadPool.QueueUserWorkItem((state) =>
            {
                JSONRequestResult requestResult = null;
                NameValueCollection parameters = context.Request.QueryString;
                try
                {
                    if (!IsAuthorized(context))
                    {
                        Root.LogService.Warning("MCBServerService: Unauthorized client: " + remoteEndPointString);
                        context.Response.StatusCode = 401;
                        context.Response.StatusDescription = "Unauthorized";
                        context.Response.Headers[HttpResponseHeader.WwwAuthenticate] = "Basic realm=\"" + AuthenticationRealm + "\"";
                        context.Response.Close();
                        AddLastConnection(parameters, remoteEndPointString, "UNAUTHORIZED", null, "Invalid credentials");
                        return;
                    }

                    string bodyError;
                    parameters = ReadRequestParameters(context.Request, out bodyError);
                    if (bodyError != null)
                    {
                        Root.LogService.Error("MCBServerService: Invalid request body from " + remoteEndPointString + ": " + bodyError);
                        requestResult = new JSONRequestResult();
                        requestResult.error = true;
                        requestResult.descripcion_error = bodyError;
                        requestResult.tipo = String.Empty;
                        requestResult.id_mov = String.Empty;
                        requestResult.numero_ticket = String.Empty;
                    }
                    else
                    {
                        requestResult = ProcessJsonReceived(context, parameters);
                    }

                    if (requestResult != null)
                    {
                        string jsonOut = JsonConvert.SerializeObject(requestResult, Formatting.Indented);
                        byte[] writeBuffer = Encoding.UTF8.GetBytes(jsonOut);
                        context.Response.StatusCode = 200;
                        context.Response.StatusDescription = "OK";
                        context.Response.ContentType = "application/json; charset=utf-8";
                        context.Response.ContentLength64 = writeBuffer.Length;
                        context.Response.OutputStream.Write(writeBuffer, 0, writeBuffer.Length);
                        context.Response.OutputStream.Close();

                        AddLastConnection(parameters, remoteEndPointString,
                            requestResult.error ? "ERROR" : (requestResult.duplicate ? "DUPLICATE" : "OK"),
                            requestResult.numero_ticket, requestResult.descripcion_error);
                    }
                    else
                    {
                        AddLastConnection(parameters, remoteEndPointString, "ERROR", null, "No result");
                    }
                }
                catch (Exception ex)
                {
                    Root.LogService.Error("MCBServerService: ERROR with client " + remoteEndPointString + ": " + ex.Message);
                    // The ticket may already exist even if sending the response failed
                    AddLastConnection(parameters, remoteEndPointString, "ERROR",
                        (requestResult != null) ? requestResult.numero_ticket : null, ex.Message);

                    // Don't leave the client waiting for a response that will never arrive
                    try
                    {
                        context.Response.StatusCode = 500;
                        context.Response.Close();
                    }
                    catch (Exception)
                    {
                        context.Response.Abort();
                    }
                }
            });

            if (!_lazyFinish)
                _listener.BeginGetContext(AcceptClient, listener);
        }

        // Query string parameters, overridden by the properties of a JSON body if present
        private static NameValueCollection ReadRequestParameters(HttpListenerRequest request, out string error)
        {
            error = null;
            NameValueCollection parameters = new NameValueCollection(request.QueryString);
            if (!request.HasEntityBody)
            {
                return parameters;
            }

            if (request.ContentLength64 > MaxRequestBodyLength)
            {
                error = "Request body too large";
                return parameters;
            }

            string body;
            using (StreamReader reader = new StreamReader(request.InputStream, request.ContentEncoding ?? Encoding.UTF8))
            {
                // Bounded read: chunked requests have no Content-Length
                char[] buffer = new char[MaxRequestBodyLength + 1];
                int total = 0;
                int read;
                while ((total < buffer.Length) && ((read = reader.Read(buffer, total, buffer.Length - total)) > 0))
                {
                    total += read;
                }
                if (total > MaxRequestBodyLength)
                {
                    error = "Request body too large";
                    return parameters;
                }
                body = new string(buffer, 0, total).Trim();
            }

            if (body.Length == 0)
            {
                return parameters;
            }
            if (!body.StartsWith("{"))
            {
                error = "Invalid request body. Expected a JSON object";
                return parameters;
            }

            JObject json;
            try
            {
                using (JsonTextReader jsonReader = new JsonTextReader(new StringReader(body)))
                {
                    // Decimal keeps numbers like 20.50 exact instead of going through double
                    jsonReader.FloatParseHandling = FloatParseHandling.Decimal;
                    jsonReader.DateParseHandling = DateParseHandling.None;
                    json = JObject.Load(jsonReader);
                }
            }
            catch (JsonException)
            {
                error = "Invalid JSON body";
                return parameters;
            }

            foreach (JProperty property in json.Properties())
            {
                JValue value = property.Value as JValue;
                if ((value == null) || (value.Value == null))
                {
                    continue;
                }
                parameters[property.Name] = Convert.ToString(value.Value, CultureInfo.InvariantCulture);
            }
            return parameters;
        }

        // Line format: date|status|terminal|id_mov|numero_ticket|importe|client|description
        private void AddLastConnection(NameValueCollection parameters, string remoteEndPoint, string status, string ticketNumber, string description)
        {
            string terminal = null;
            string idMov = null;
            string importe = null;
            if (parameters != null)
            {
                terminal = parameters["terminal"];
                idMov = parameters["id_mov"];
                importe = parameters["importe"];
            }

            string line = String.Join("|", new string[]
            {
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                status,
                SanitizeField(terminal),
                SanitizeField(idMov),
                SanitizeField(ticketNumber),
                SanitizeField(importe),
                SanitizeField(remoteEndPoint),
                SanitizeField(description)
            });

            lock (_lastConnections)
            {
                _lastConnections.Enqueue(line);
                while (_lastConnections.Count > MaxLastConnections)
                {
                    _lastConnections.Dequeue();
                }
            }
        }

        private static string SanitizeField(string value)
        {
            if (String.IsNullOrEmpty(value))
            {
                return String.Empty;
            }
            return value.Replace('|', ' ').Replace('\r', ' ').Replace('\n', ' ');
        }

        #region SSL and Authentication

        private bool IsBasicAuthenticationRequired()
        {
            return !String.IsNullOrEmpty(mUser) && !String.IsNullOrEmpty(mPassword);
        }

        private bool IsAuthorized(HttpListenerContext context)
        {
            if (!IsBasicAuthenticationRequired())
            {
                return true;
            }

            HttpListenerBasicIdentity identity = (context.User != null) ? context.User.Identity as HttpListenerBasicIdentity : null;
            if (identity == null)
            {
                return false;
            }

            // Non-short-circuit '&' so both comparisons always run
            return FixedTimeEquals(identity.Name, mUser) & FixedTimeEquals(identity.Password, mPassword);
        }

        private static bool FixedTimeEquals(string a, string b)
        {
            byte[] x = Encoding.UTF8.GetBytes(a ?? String.Empty);
            byte[] y = Encoding.UTF8.GetBytes(b ?? String.Empty);

            int diff = x.Length ^ y.Length;
            for (int i = 0; (i < x.Length) && (i < y.Length); i++)
            {
                diff |= x[i] ^ y[i];
            }
            return diff == 0;
        }

        #region SSL Registration

        private void EnsureSslRegistration(string prefix, int port)
        {
            try
            {
                string thumbprint = new X509Certificate2(ReadResource(CertificateResourceCer)).Thumbprint;

                bool certificateInstalled = IsCertificateInstalled(thumbprint);
                bool bindingRegistered = IsSslBindingRegistered(port, thumbprint);
                bool urlAclRegistered = IsUrlAclRegistered(prefix);
                bool tls12Enabled = IsTls12ServerEnabled();
                if (certificateInstalled && bindingRegistered && urlAclRegistered && tls12Enabled)
                {
                    return;
                }

                if (!IsRunningAsAdministrator())
                {
                    Root.LogService.Error("MCBServerService: SSL not registered (certificate=" + certificateInstalled +
                        ", sslcert=" + bindingRegistered + ", urlacl=" + urlAclRegistered + ", tls12=" + tls12Enabled +
                        "). Run the application once as administrator to register it.");
                    return;
                }

                if (!certificateInstalled)
                {
                    InstallCertificate();
                }
                if (!bindingRegistered)
                {
                    RegisterSslBinding(port, thumbprint);
                }
                if (!urlAclRegistered)
                {
                    RegisterUrlAcl(prefix);
                }
                if (!tls12Enabled)
                {
                    EnableTls12Server();
                }
            }
            catch (Exception ex)
            {
                Root.LogService.Error("MCBServerService: ERROR registering SSL certificate: " + ex.Message);
            }
        }

        // Windows 7 ships with TLS 1.1/1.2 disabled server-side, and current browsers require TLS 1.2
        private static bool IsTls12ServerEnabled()
        {
            Version version = Environment.OSVersion.Version;
            bool isWindows7 = (Environment.OSVersion.Platform == PlatformID.Win32NT) && (version.Major == 6) && (version.Minor == 1);
            if (!isWindows7)
            {
                return true;
            }

            using (RegistryKey key = Registry.LocalMachine.OpenSubKey(SchannelTls12ServerKey))
            {
                if (key == null)
                {
                    return false;
                }
                return (Convert.ToInt32(key.GetValue("Enabled", 1)) != 0) &&
                       (Convert.ToInt32(key.GetValue("DisabledByDefault", 1)) == 0);
            }
        }

        private void EnableTls12Server()
        {
            using (RegistryKey key = Registry.LocalMachine.CreateSubKey(SchannelTls12ServerKey))
            {
                key.SetValue("Enabled", 1, RegistryValueKind.DWord);
                key.SetValue("DisabledByDefault", 0, RegistryValueKind.DWord);
            }

            Root.LogService.Warning("MCBServerService: TLS 1.2 server enabled in Schannel. Windows must be restarted to apply it.");
        }

        private static bool IsCertificateInstalled(string thumbprint)
        {
            X509Store store = new X509Store(StoreName.My, StoreLocation.LocalMachine);
            store.Open(OpenFlags.ReadOnly);
            try
            {
                foreach (X509Certificate2 certificate in store.Certificates.Find(X509FindType.FindByThumbprint, thumbprint, false))
                {
                    if (certificate.HasPrivateKey)
                    {
                        return true;
                    }
                }
                return false;
            }
            finally
            {
                store.Close();
            }
        }

        private void InstallCertificate()
        {
            X509Certificate2 certificate = new X509Certificate2(ReadResource(CertificateResourcePfx), CertificatePassword,
                X509KeyStorageFlags.MachineKeySet | X509KeyStorageFlags.PersistKeySet);

            X509Store store = new X509Store(StoreName.My, StoreLocation.LocalMachine);
            store.Open(OpenFlags.ReadWrite);
            try
            {
                store.Add(certificate);
            }
            finally
            {
                store.Close();
            }

            Root.LogService.Log("MCBServerService: Certificate " + certificate.Thumbprint + " installed in LocalMachine\\My");
        }

        private static bool IsSslBindingRegistered(int port, string thumbprint)
        {
            string output;
            RunNetsh("http show sslcert ipport=0.0.0.0:" + port, out output);
            return output.IndexOf(thumbprint, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private void RegisterSslBinding(int port, string thumbprint)
        {
            string ipPort = "0.0.0.0:" + port;
            string output;

            // Remove any previous binding on this port (e.g. another certificate)
            RunNetsh("http delete sslcert ipport=" + ipPort, out output);

            int exitCode = RunNetsh("http add sslcert ipport=" + ipPort + " certhash=" + thumbprint +
                " appid=" + SslBindingAppId + " certstorename=MY", out output);
            if (exitCode != 0)
            {
                throw new InvalidOperationException("netsh http add sslcert failed: " + output.Trim());
            }

            Root.LogService.Log("MCBServerService: SSL certificate bound to " + ipPort);
        }

        private static bool IsUrlAclRegistered(string prefix)
        {
            string output;
            RunNetsh("http show urlacl url=" + prefix, out output);
            return output.IndexOf(prefix, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private void RegisterUrlAcl(string prefix)
        {
            if (prefix.IndexOfAny(new char[] { ' ', '\t', '"' }) >= 0)
            {
                throw new ArgumentException("Invalid URL prefix: " + prefix);
            }

            // SDDL "WD" = Everyone, independent of the Windows language
            string output;
            int exitCode = RunNetsh("http add urlacl url=" + prefix + " sddl=D:(A;;GX;;;WD)", out output);
            if (exitCode != 0)
            {
                Root.LogService.Warning("MCBServerService: netsh http add urlacl failed: " + output.Trim());
                return;
            }

            Root.LogService.Log("MCBServerService: URL reservation added for " + prefix);
        }

        private static bool IsRunningAsAdministrator()
        {
            WindowsPrincipal principal = new WindowsPrincipal(WindowsIdentity.GetCurrent());
            return principal.IsInRole(WindowsBuiltInRole.Administrator);
        }

        private static int RunNetsh(string arguments, out string output)
        {
            ProcessStartInfo startInfo = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "netsh.exe"), arguments);
            startInfo.UseShellExecute = false;
            startInfo.CreateNoWindow = true;
            startInfo.RedirectStandardOutput = true;

            using (Process process = Process.Start(startInfo))
            {
                output = process.StandardOutput.ReadToEnd();
                process.WaitForExit();
                return process.ExitCode;
            }
        }

        private static byte[] ReadResource(string name)
        {
            using (Stream stream = typeof(MCBServerService).Assembly.GetManifestResourceStream(name))
            {
                if (stream == null)
                {
                    throw new InvalidOperationException("Embedded resource not found: " + name);
                }

                byte[] data = new byte[stream.Length];
                int offset = 0;
                while (offset < data.Length)
                {
                    int read = stream.Read(data, offset, data.Length - offset);
                    if (read <= 0)
                    {
                        break;
                    }
                    offset += read;
                }
                return data;
            }
        }

        #endregion

        #endregion

        #region Process

        #region Process Classes

        public class JSONRequestRequest
        {
            public string tipo { get; set; }
            public string id_mov { get; set; }
            public decimal importe { get; set; }
            public string terminal { get; set; }
        }

        public class JSONRequestResult
        {
            public string tipo { get; set; }
            public string id_mov { get; set; }
            public bool error { get; set; }
            public string descripcion_error { get; set; }
            public string numero_ticket { get; set; }

            [JsonIgnore]
            public bool duplicate { get; set; }
        }

        private sealed class ProcessedRequest
        {
            public bool Completed;
            public decimal Importe;
            public string TicketNumber;
        }

        #endregion

        private JSONRequestResult ProcessJsonReceived(HttpListenerContext context, NameValueCollection request)
        {
            JSONRequestResult result = new JSONRequestResult();
            result.error = true;
            result.descripcion_error = "Unknown error";
            result.tipo = String.Empty;
            result.id_mov = String.Empty;
            result.numero_ticket = String.Empty;

            if (mEnabled == false)
            {
                result.error = true;
                result.descripcion_error = "MCBServer not enabled";
                return result;
            }
            if (mActived == false)
            {
                result.error = true;
                result.descripcion_error = "MCBServer not actived";
                return result;
            }

            string method = context.Request.Url.LocalPath;
            method = method.ToLower().TrimStart('/');
            Root.LogService.Log("MCBServerService: Method: " + method + ", from client: " + context.Request.RemoteEndPoint.ToString());
            switch (method)
            {
                #region CrearPagoMCB Command

                case "crearpagomcb":
                case "pagopendiente/crearpagomcb":
                case "api/pagopendiente/crearpagomcb":
                    {
                        try
                        {
                            result.tipo = request["tipo"] ?? String.Empty;
                            result.id_mov = request["id_mov"] ?? String.Empty;

                            JSONRequestRequest trequest;
                            string validationError;
                            if (!TryParseCrearPagoRequest(request, out trequest, out validationError))
                            {
                                result.error = true;
                                result.descripcion_error = validationError;
                                Root.LogService.Error("MCBServerService: Invalid request from " + context.Request.RemoteEndPoint + ": " + validationError +
                                    " (terminal: " + request["terminal"] + " id_mov: " + request["id_mov"] + " importe: " + request["importe"] + ")");
                                break;
                            }

                            Root.LogService.Warning("MCBServerService - terminal: " + trequest.terminal + " id_mov: " + trequest.id_mov + " importe: " + trequest.importe + " tipo: " + trequest.tipo);

                            result.tipo = trequest.tipo;
                            result.id_mov = trequest.id_mov;

                            ProcessedRequest processed = GetProcessedRequest(trequest);
                            if (processed == null)
                            {
                                CreateTicket(trequest, result);
                            }
                            else
                            {
                                // Also serializes a retry that arrives while the original request is still running
                                lock (processed)
                                {
                                    if (!processed.Completed)
                                    {
                                        try
                                        {
                                            CreateTicket(trequest, result);
                                        }
                                        finally
                                        {
                                            if (!result.error)
                                            {
                                                processed.Completed = true;
                                                processed.Importe = trequest.importe;
                                                processed.TicketNumber = result.numero_ticket;
                                            }
                                        }
                                    }
                                    else if (processed.Importe != trequest.importe)
                                    {
                                        result.error = true;
                                        result.descripcion_error = "id_mov already used with a different importe";
                                        Root.LogService.Error("MCBServerService: Duplicate request with different importe. terminal: " + trequest.terminal +
                                            " id_mov: " + trequest.id_mov + " importe: " + trequest.importe + " original importe: " + processed.Importe);
                                    }
                                    else
                                    {
                                        result.error = false;
                                        result.descripcion_error = String.Empty;
                                        result.numero_ticket = processed.TicketNumber;
                                        result.duplicate = true;
                                        Root.LogService.Warning("MCBServerService: Duplicate request. terminal: " + trequest.terminal +
                                            " id_mov: " + trequest.id_mov + " -> returning existing ticket " + processed.TicketNumber);
                                    }
                                }
                            }
                        }
                        catch (Exception ex)
                        {
                            result.error = true;
                            result.descripcion_error = "Error excepcion. " + ex.Message;
                            break;
                        }
                    }
                    break;

                #endregion

                default:
                    result.error = true;
                    result.descripcion_error = "Invalid url path";
                    break;
            }
            return result;
        }

        private static bool TryParseCrearPagoRequest(NameValueCollection request, out JSONRequestRequest trequest, out string error)
        {
            trequest = null;

            string terminal = (request["terminal"] ?? String.Empty).Trim();
            string idMov = (request["id_mov"] ?? String.Empty).Trim();
            string importeText = (request["importe"] ?? String.Empty).Trim();
            string tipo = (request["tipo"] ?? String.Empty).Trim();

            if (terminal.Length == 0)
            {
                error = "Missing parameter: terminal";
                return false;
            }
            if (idMov.Length == 0)
            {
                error = "Missing parameter: id_mov";
                return false;
            }
            if (importeText.Length == 0)
            {
                error = "Missing parameter: importe";
                return false;
            }

            decimal importe;
            if (!ImporteRegex.IsMatch(importeText) ||
                !Decimal.TryParse(importeText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out importe))
            {
                error = "Invalid importe format. Expected YYY or YYY.XX";
                return false;
            }
            if (importe <= 0)
            {
                error = "Invalid importe. Must be greater than 0";
                return false;
            }

            trequest = new JSONRequestRequest();
            trequest.terminal = terminal;
            trequest.id_mov = idMov;
            trequest.importe = importe;
            trequest.tipo = tipo;

            error = null;
            return true;
        }

        private ProcessedRequest GetProcessedRequest(JSONRequestRequest request)
        {
            if (!EnableDuplicateRequestProtection || String.IsNullOrEmpty(request.terminal) || String.IsNullOrEmpty(request.id_mov))
            {
                return null;
            }

            // Length prefix avoids collisions like ("a|b","c") vs ("a","b|c")
            string key = request.terminal.Length + ":" + request.terminal + "|" + request.id_mov;

            lock (_processedRequests)
            {
                ProcessedRequest processed;
                if (!_processedRequests.TryGetValue(key, out processed))
                {
                    processed = new ProcessedRequest();
                    _processedRequests.Add(key, processed);
                    _processedRequestsOrder.Enqueue(key);
                    while (_processedRequestsOrder.Count > MaxProcessedRequests)
                    {
                        _processedRequests.Remove(_processedRequestsOrder.Dequeue());
                    }
                }
                return processed;
            }
        }

        private void CreateTicket(JSONRequestRequest trequest, JSONRequestResult result)
        {
            decimal ticketValue = trequest.importe;
            string comment = "MCB-" + trequest.terminal + "-" + trequest.id_mov;

            bool ticketTypeIsBets = Root.ConfigService.GetBool("MCBServer.WorkAsBets");
            byte ticketTypeIsAux = 0;
            string ticketAuxConcept = String.Empty;
            if (Root.ConfigService.ExistsConfig("MCBServer.Aux"))
            {
                ticketTypeIsAux = Root.ConfigService.GetByte("MCBServer.Aux");
                ticketAuxConcept = Root.ConfigService.GetString("MCBServer.AuxConcept");
                if (ticketTypeIsBets) ticketTypeIsBets = ticketTypeIsAux == 0;
            }

            string ticketType = Root.ConfigService.GetString("MCBServer.TicketType");
            if (String.IsNullOrEmpty(ticketType))
            {
                ticketType = "MCBingo";
            }

            // Create TicketServer ticket
            TicketActions mTicketActions = new TicketActions(false);
            mTicketActions.SetSecureMode(Root.ConfigService.GetByte("TicketServer.ConnectionMode") == 1);
            mTicketActions.ConfigTicketServerAddress = Root.ConfigService.GetString("TicketServer.Address");
            mTicketActions.ConfigTicketServerPort = (int)Root.ConfigService.GetUInt("TicketServer.Port");
            mTicketActions.WebUser = Root.ConfigService.GetString("TicketServer.WebLogin");
            mTicketActions.WebPassword = Root.ConfigService.GetString("TicketServer.WebPassword");
            mTicketActions.TicketServerUser = Root.ConfigService.GetString("TicketServer.Login");
            mTicketActions.TicketServerPassword = Root.ConfigService.GetString("TicketServer.Password");
            TicketActions.TicketInfo ti;
            bool result2 = mTicketActions.CreateTicket(ticketValue, comment, ticketType, false, ticketTypeIsBets, ticketTypeIsAux, ticketAuxConcept, out ti);
            if (result2 == false)
            {
                SafeInvokeUtils.CallSafeFunction0((System.Windows.Forms.Control)SyncroObject.SyncronizedObject,
                    delegate()
                    {
                        if (Root.ErrorService.IsErrorSet("MCBSERVER-020", "Create ticket") == false)
                        {
                            Root.ErrorService.SetError("MCBSERVER-020", "Create ticket", "Comment: " + comment + " Value: " + ticketValue);
                            Root.LogService.Error("CreateTicket", mTicketActions.LastExceptionMessage);
                        }
                    });
                result.error = true;
                result.descripcion_error = "Error creating TicketServer ticket. " + mTicketActions.LastExceptionMessage;
            }
            else
            {
                result.error = false;
                result.descripcion_error = String.Empty;
                result.numero_ticket = ti.ticketNumber;

                // Log and Show on screen
                Log(CCMProtocolLogLevel.Ticket, "MCB - Terminal: " + trequest.terminal + " Value: " + ticketValue);
            }
        }

        #endregion

        #endregion

        #region Events

        void GameService_OnShutdownGame(IGameService sender, GameEventArgs e)
        {
            Deactive();
        }

        void GameService_OnStartUpGame(IGameService sender, GameEventArgs e)
        {
            Active();
        }

        #endregion

        public event CCMProtocolCheckAmountIsAvailableDelegate OnCheckAmountIsAvailable;

        public event CCMProtocolLogDelegate OnLog;

        #region ICCMProtocol Members

        public void Log(CCMProtocolLogLevel level, string text)
        {
            if (mEnabled)
            {
                if (OnLog != null)
                {
                    OnLog(level, "MCBServer. " + text);
                }
            }
        }


        public void LogException(Exception ex)
        {
            // Not Used
        }

        #endregion
    }
}