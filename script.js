let todosLosDatos = [];
let historialNavegacion = [];
let carruselesActivos = [];

// Lectura segura del almacenamiento local para evitar errores si algún dato está dañado.
function leerAlmacenamiento(clave, valorPredeterminado) {
    try {
        const valor = localStorage.getItem(clave);
        return valor === null ? valorPredeterminado : JSON.parse(valor);
    } catch (error) {
        console.warn(`No se pudo leer ${clave} del almacenamiento local.`, error);
        return valorPredeterminado;
    }
}

const historialGuardado = leerAlmacenamiento('historialKaizoku', []);
let historialBusqueda = Array.isArray(historialGuardado) ? historialGuardado : [];
// Favoritos y pendientes pertenecen a cada navegador/dispositivo; no requieren cuenta.
const favoritosGuardados = leerAlmacenamiento('kaizokuFavoritos', []);
const pendientesGuardados = leerAlmacenamiento('kaizokuPendientes', []);
let listasPersonales = {
    favoritos: Array.isArray(favoritosGuardados) ? favoritosGuardados : [],
    pendientes: Array.isArray(pendientesGuardados) ? pendientesGuardados : []
};

const pantallaInicio = document.getElementById('pantalla-inicio');
const pantallaResultados = document.getElementById('pantalla-resultados');
const contenedorCarruseles = document.getElementById('contenedor-carruseles');
const inputBusqueda = document.getElementById('input-busqueda');
const btnBuscar = document.getElementById('btn-buscar');
const listaHistorial = document.getElementById('historial-busqueda');
const tituloPantalla = document.getElementById('titulo-pantalla');
const contenidoResultados = document.getElementById('contenido-resultados');
const btnAtras = document.getElementById('btn-atras');
const lightbox = document.getElementById('lightbox');
const imgLightbox = document.getElementById('img-lightbox');
const dropdownMenu = document.getElementById('dropdown-menu');

// 1. Cargar Datos
fetch('datos.json')
    .then(res => res.json())
    .then(datos => {
        todosLosDatos = datos;
        actualizarSugerenciasPaises();
        dibujarInicio();
        actualizarHistorialVisual();
        habilitarArrastreTactil(); // Activamos el arrastre al cargar
    })
    .catch(error => console.error("Error cargando datos.json:", error));

// 2. Limpiar Texto
function limpiarTexto(texto) {
    if (!texto) return "";
    return texto.toString().toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/ñ/g, 'n')
        .trim();
}

// 3. Menú Desplegable
function toggleMenu() {
    dropdownMenu.classList.toggle('oculto');
}
document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-container')) dropdownMenu.classList.add('oculto');
    if (!e.target.closest('.buscador-container')) listaHistorial.classList.add('oculto');
});

// 4. Algoritmo de Similitud
function calcularSimilitud(a, b) {
    if (a === b) return 1.0;
    if (a.length === 0 || b.length === 0) return 0.0;
    let matriz = Array(a.length + 1).fill(null).map(() => Array(b.length + 1).fill(null));
    for (let i = 0; i <= a.length; i++) matriz[i][0] = i;
    for (let j = 0; j <= b.length; j++) matriz[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const costo = (a[i - 1] === b[j - 1]) ? 0 : 1;
            matriz[i][j] = Math.min(matriz[i - 1][j] + 1, matriz[i][j - 1] + 1, matriz[i - 1][j - 1] + costo);
        }
    }
    const distancia = matriz[a.length][b.length];
    return 1.0 - (distancia / Math.max(a.length, b.length));
}

// 5. Búsqueda inteligente con tolerancia a errores en nombres de actores
// Se comparan los nombres individualmente para evitar que la lista completa del reparto
// perjudique la similitud. También se toleran letras omitidas, cambiadas o intercambiadas.
function obtenerNombresActores(item) {
    if (!item || !item.actores) return [];
    const actores = Array.isArray(item.actores) ? item.actores : [item.actores];
    return actores.flatMap(valor => String(valor).split(/[,;|/]+/))
        .map(nombre => nombre.trim())
        .filter(Boolean);
}

function distanciaLevenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let anterior = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const actual = [i];
        for (let j = 1; j <= b.length; j++) {
            const costo = a[i - 1] === b[j - 1] ? 0 : 1;
            actual[j] = Math.min(actual[j - 1] + 1, anterior[j] + 1, anterior[j - 1] + costo);
        }
        anterior = actual;
    }
    return anterior[b.length];
}

function similitudNombreActor(busqueda, nombre) {
    const consulta = limpiarTexto(busqueda).replace(/[^a-z0-9 ]/g, ' ').trim();
    const candidato = limpiarTexto(nombre).replace(/[^a-z0-9 ]/g, ' ').trim();
    if (!consulta || !candidato) return 0;
    if (candidato === consulta || candidato.includes(consulta)) return 1;

    const palabrasConsulta = consulta.split(/\\s+/).filter(Boolean);
    const palabrasCandidato = candidato.split(/\\s+/).filter(Boolean);
    if (!palabrasConsulta.length || !palabrasCandidato.length) return 0;

    // Cada palabra escrita debe acercarse a alguna palabra del nombre.
    // También acepta fragmentos y letras omitidas, sin exigir el nombre completo.
    const puntuaciones = palabrasConsulta.map(palabra => {
        let mejor = 0;
        for (const objetivo of palabrasCandidato) {
            if (objetivo.startsWith(palabra) || palabra.startsWith(objetivo)) {
                mejor = Math.max(mejor, Math.min(palabra.length, objetivo.length) / Math.max(palabra.length, objetivo.length));
            }
            if (objetivo.includes(palabra) || palabra.includes(objetivo)) {
                mejor = Math.max(mejor, Math.min(palabra.length, objetivo.length) / Math.max(palabra.length, objetivo.length));
            }
            const distancia = distanciaLevenshtein(palabra, objetivo);
            const similitud = 1 - distancia / Math.max(palabra.length, objetivo.length);
            mejor = Math.max(mejor, similitud);
        }
        return mejor;
    });

    // Las consultas de una sola palabra pueden coincidir con el nombre o el apellido.
    return puntuaciones.reduce((suma, valor) => suma + valor, 0) / puntuaciones.length;
}

function umbralActor(busqueda) {
    const palabras = limpiarTexto(busqueda).split(/\\s+/).filter(Boolean);
    const longitud = palabras.join('').length;
    // Consultas cortas requieren más precisión para evitar demasiados falsos positivos.
    if (longitud <= 3) return 0.90;
    if (longitud <= 5) return 0.68;
    return 0.64;
}

function mejorCoincidenciaActor(texto, item) {
    return obtenerNombresActores(item).reduce(
        (mejor, nombre) => Math.max(mejor, similitudNombreActor(texto, nombre)), 0
    );
}

function ejecutarBusqueda() {
    const texto = inputBusqueda.value.trim();
    if (!texto) return;

    if (!historialBusqueda.includes(texto)) {
        historialBusqueda.unshift(texto);
        if (historialBusqueda.length > 5) historialBusqueda.pop();
        try {
            localStorage.setItem('historialKaizoku', JSON.stringify(historialBusqueda));
        } catch (error) {
            console.warn('No se pudo guardar el historial de búsqueda.', error);
        }
        actualizarHistorialVisual();
    }
    listaHistorial.classList.add('oculto');
    realizarBusquedaInteligente(texto);
}

function realizarBusquedaInteligente(texto) {
    cambiarPantalla(`Resultados para: '${texto}'`, 'buscar', texto);
    contenidoResultados.innerHTML = '';
    const busquedaLimpia = limpiarTexto(texto);

    // Si la consulta coincide con un país, mostramos carruseles separados
    // por categoría, usando únicamente títulos que tengan el país registrado.
    const resultadosPais = buscarPorPais(texto);
    if (resultadosPais !== null) {
        dibujarCarruselesPorPais(texto, resultadosPais);
        return;
    }

    let exactos = [];
    let sugeridos = [];
    let esGeneroOActor = false;

    todosLosDatos.forEach(item => {
        const t_limpio = limpiarTexto(item.titulo);
        const g_limpio = limpiarTexto(item.genero);
        const nombresActores = obtenerNombresActores(item);
        const coincidenciaActor = mejorCoincidenciaActor(texto, item);
        const actorCoincide = nombresActores.some(nombre =>
            similitudNombreActor(texto, nombre) >= umbralActor(texto)
        );

        if (g_limpio === busquedaLimpia || actorCoincide) esGeneroOActor = true;
        if (t_limpio.includes(busquedaLimpia) || g_limpio.includes(busquedaLimpia) || actorCoincide) {
            exactos.push(item);
        } else {
            const sim_t = calcularSimilitud(busquedaLimpia, t_limpio);
            if (sim_t >= 0.55 || coincidenciaActor >= umbralActor(texto)) {
                sugeridos.push({item, puntuacion: Math.max(sim_t, coincidenciaActor)});
            }
        }
    });
    sugeridos.sort((a, b) => b.puntuacion - a.puntuacion);
    sugeridos = sugeridos.map(resultado => resultado.item);

    if (exactos.length === 0) {
        contenidoResultados.innerHTML = '<p style="color:#ff5555; font-size: 18px;">No encontramos coincidencia exacta.</p>';
        if (sugeridos.length > 0) {
            contenidoResultados.innerHTML += '<h3 style="color:#00A8E8;">¿Quizás quisiste decir esto?</h3>';
            dibujarGrilla(sugeridos);
        } else {
            contenidoResultados.innerHTML += '<h3 style="color:#00A8E8;">Aquí tienes lo más popular:</h3>';
            dibujarGrilla(todosLosDatos.slice(0, 5));
        }
    } else {
        if (esGeneroOActor) dibujarCarruselesAgrupados(exactos);
        else dibujarGrilla(exactos);

        if (sugeridos.length > 0) {
            contenidoResultados.innerHTML += '<h3 style="color:#00A8E8; margin-top:20px;">También te podría interesar:</h3>';
            dibujarGrilla(sugeridos);
        }
    }
}


// Sugerencias de países tomadas únicamente de los registros existentes del catálogo.
function actualizarSugerenciasPaises() {
    const lista = document.getElementById('lista-paises');
    if (!lista) return;
    const paises = [...new Set(todosLosDatos.flatMap(obtenerPaises))]
        .sort((a, b) => a.localeCompare(b, 'es'));
    lista.innerHTML = '';
    paises.forEach(pais => {
        const opcion = document.createElement('option');
        opcion.value = pais;
        lista.appendChild(opcion);
    });
}

// Búsqueda por país. Acepta el campo pais como texto o como arreglo de países.
function obtenerPaises(item) {
    if (!item || item.pais == null) return [];
    const valores = Array.isArray(item.pais) ? item.pais : [item.pais];
    return valores.map(p => String(p).trim()).filter(Boolean);
}

function buscarPorPais(texto) {
    const consulta = limpiarTexto(texto).trim();
    if (!consulta) return null;

    const conPais = todosLosDatos.filter(item => obtenerPaises(item).length > 0);
    const coincidencias = conPais.filter(item => obtenerPaises(item).some(pais => {
        const nombre = limpiarTexto(pais).trim();
        return nombre === consulta || nombre.includes(consulta) || consulta.includes(nombre);
    }));

    // null significa que no se detectó una búsqueda de país;
    // un arreglo vacío significa que el país sí se reconoció en los datos, pero sin títulos.
    const paisesConocidos = [...new Set(conPais.flatMap(obtenerPaises).map(p => limpiarTexto(p).trim()))];
    const parecePais = paisesConocidos.some(pais => pais === consulta || pais.includes(consulta) || consulta.includes(pais));
    return parecePais ? coincidencias : null;
}

function dibujarCarruselesPorPais(paisBuscado, items) {
    contenidoResultados.innerHTML = '';
    const encabezado = document.createElement('h3');
    encabezado.className = 'encabezado-pais';
    encabezado.textContent = `Producciones de ${paisBuscado}`;
    contenidoResultados.appendChild(encabezado);

    if (!items.length) {
        contenidoResultados.innerHTML += '<p>No hay títulos disponibles registrados para ese país.</p>';
        return;
    }

    const categorias = [
        { nombre: 'Películas', coincide: tipo => limpiarTexto(tipo).includes('pelicula') },
        { nombre: 'Series', coincide: tipo => limpiarTexto(tipo).includes('serie') },
        { nombre: 'Anime', coincide: tipo => limpiarTexto(tipo).includes('anime') },
        { nombre: 'Novelas', coincide: tipo => limpiarTexto(tipo).includes('novela') }
    ];

    categorias.forEach(categoria => {
        const grupo = items.filter(item => categoria.coincide(item.tipo || ''));
        if (grupo.length) {
            crearSeccionCarrusel(`${categoria.nombre} de ${paisBuscado}`, grupo, contenidoResultados, false, categoria.nombre);
        }
    });
}

// NUEVA FUNCIÓN: Agrupar resultados de búsqueda en carruseles por tipo
function dibujarCarruselesAgrupados(items) {
    const grupos = {};
    items.forEach(item => {
        if (!grupos[item.tipo]) grupos[item.tipo] = [];
        grupos[item.tipo].push(item);
    });

    for (const tipo in grupos) {
        // Creamos un carrusel por cada tipo encontrado
        crearSeccionCarrusel(`${tipo}s encontrados`, grupos[tipo], contenidoResultados, false, tipo);
    }
}

// 6. Dibujar Inicio
function dibujarInicio() {
    contenedorCarruseles.innerHTML = '';
    carruselesActivos.forEach(clearInterval);
    carruselesActivos = [];

    // No se muestra un ranking de búsquedas: GitHub Pages no comparte
    // estadísticas entre visitantes sin un servicio externo.
    const tipos = ['Película', 'Serie', 'Novela', 'Anime'];
    tipos.forEach(tipo => {
        const items = todosLosDatos.filter(i => limpiarTexto(i.tipo).includes(limpiarTexto(tipo)));
        if (items.length > 0) crearSeccionCarrusel(`${tipo}s`, items, contenedorCarruseles, false, tipo);
    });
}

// 8. Crear Carrusel
function crearSeccionCarrusel(titulo, items, contenedorPadre, tieneVerTodo, tipoGenero) {
    const seccion = document.createElement('div');
    seccion.className = 'seccion-carrusel';
    
    const cabecera = document.createElement('div');
    cabecera.className = 'cabecera-carrusel';
    cabecera.innerHTML = `<h2>${titulo}</h2>`;
    
    const controles = document.createElement('div');
    controles.className = 'controles-carrusel';
    
    if (tieneVerTodo) {
        const btnVerTodo = document.createElement('button');
        btnVerTodo.className = 'btn-ver-todo';
        btnVerTodo.textContent = 'Ver todo ▸';
        btnVerTodo.onclick = () => verListaCompletaGenero(titulo.replace('🎭 ', ''), tipoGenero);
        controles.appendChild(btnVerTodo);
    }

    const btnIzq = document.createElement('button');
    btnIzq.className = 'btn-flecha';
    btnIzq.textContent = '◀';
    
    const btnDer = document.createElement('button');
    btnDer.className = 'btn-flecha';
    btnDer.textContent = '▶';

    controles.appendChild(btnIzq);
    controles.appendChild(btnDer);
    cabecera.appendChild(controles);

    const fila = document.createElement('div');
    fila.className = 'contenedor-tarjetas';
    
    items.forEach(item => fila.appendChild(crearTarjeta(item)));

    seccion.appendChild(cabecera);
    seccion.appendChild(fila);
    contenedorPadre.appendChild(seccion);

    const scrollAmount = 180 * 2;
    btnIzq.onclick = () => fila.scrollLeft -= scrollAmount;
    btnDer.onclick = () => fila.scrollLeft += scrollAmount;

    // Auto-avance
    let posicionAuto = 0;
    let pausado = false;
    fila.addEventListener('mouseenter', () => pausado = true);
    fila.addEventListener('mouseleave', () => pausado = false);
    fila.addEventListener('touchstart', () => pausado = true);
    fila.addEventListener('touchend', () => pausado = false);

    const autoPlay = setInterval(() => {
        if (pausado || items.length <= 4) return;
        posicionAuto += scrollAmount;
        if (posicionAuto >= fila.scrollWidth - fila.clientWidth) {
            posicionAuto = 0;
        }
        fila.scrollTo({ left: posicionAuto, behavior: 'smooth' });
    }, 3500);

    carruselesActivos.push(autoPlay);
}

// 9. Tarjeta Base
function crearTarjeta(item) {
    const div = document.createElement('div');
    div.className = 'tarjeta';
    const rutaFoto = item.imagen ? `fotos/${item.imagen}` : 'https://via.placeholder.com/150x220?text=Sin+Foto';

    div.innerHTML = `
        <img src="${rutaFoto}" alt="${item.titulo}">
        <h3>${item.titulo}</h3>
        <p>${item.anio || ''}</p>
    `;
    div.onclick = () => verDetalle(item.titulo);
    return div;
}

function dibujarGrilla(items) {
    const grid = document.createElement('div');
    grid.className = 'contenedor-tarjetas';
    grid.style.flexWrap = 'wrap'; // Para que se ajusten si son muchos
    items.forEach(item => grid.appendChild(crearTarjeta(item)));
    contenidoResultados.appendChild(grid);
}

// 10. Mostrar Géneros
function mostrarGeneros(tipo) {
    dropdownMenu.classList.add('oculto');
    cambiarPantalla(`Explorando ${tipo}s`, 'generos', tipo);
    contenidoResultados.innerHTML = '';
    
    const itemsTipo = todosLosDatos.filter(i => limpiarTexto(i.tipo).includes(limpiarTexto(tipo)));
    const generosUnicos = [...new Set(itemsTipo.map(i => i.genero).filter(g => g))];

    if (generosUnicos.length === 0) {
        contenidoResultados.innerHTML = '<p>No hay géneros registrados.</p>';
        return;
    }

    generosUnicos.forEach(genero => {
        const itemsGenero = itemsTipo.filter(i => i.genero === genero);
        crearSeccionCarrusel(`🎭 ${genero}`, itemsGenero, contenidoResultados, true, tipo);
    });
}

function verListaCompletaGenero(genero, tipo) {
    cambiarPantalla(`Lista: ${genero} (${tipo}s)`, 'listaGenero', {genero, tipo});
    contenidoResultados.innerHTML = '';
    const resultados = todosLosDatos.filter(i => i.genero === genero && limpiarTexto(i.tipo).includes(limpiarTexto(tipo)));
    dibujarGrilla(resultados);
}

// 11. Detalles y reparto sin fotografías
function verDetalle(titulo) {
    cambiarPantalla(`Detalles de ${titulo}`, 'detalle', titulo);
    contenidoResultados.innerHTML = '';

    const item = todosLosDatos.find(p => p.titulo === titulo);
    if (!item) return;

    const rutaFoto = item.imagen ? `fotos/${item.imagen}` : 'https://via.placeholder.com/150x220?text=Sin+Foto';
    
    // Mostramos los nombres del reparto sin fotografías; cada nombre sigue siendo buscable.
    let actoresHTML = '';
    if (item.actores) {
        const listaActores = obtenerNombresActores(item);
        listaActores.forEach(nombreActor => {
            const nombreSeguro = nombreActor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
            actoresHTML += `
                <button type="button" class="tarjeta-actor" onclick="buscarPorActor(this.textContent)">${nombreSeguro}</button>
            `;
        });
    } else {
        actoresHTML = '<p>No registrado</p>';
    }

    const div = document.createElement('div');
    div.className = 'detalle-container';
    div.innerHTML = `
        <img src="${rutaFoto}" onclick="abrirFotoGrande('${rutaFoto}')">
        <div class="detalle-info">
            <p style="color: #00A8E8; font-size: 18px; margin-top: 0;">${item.tipo} | ${item.genero} | ${item.anio || ''}</p>
            <h3>Sinopsis:</h3>
            <p>${item.sinopsis || 'Sin sinopsis.'}</p>
            <h3>Reparto (selecciona un nombre para buscar):</h3>
            <div class="elenco-container">
                <div class="elenco-scroll">
                    ${actoresHTML}
                </div>
            </div>
        </div>
    `;
    contenidoResultados.appendChild(div);
    const accionesListas = document.createElement('div');
    accionesListas.className = 'acciones-listas';
    const btnFavorito = document.createElement('button');
    btnFavorito.type = 'button';
    btnFavorito.id = 'btn-favorito';
    btnFavorito.onclick = () => alternarEnLista('favoritos', item.titulo);
    const btnPendiente = document.createElement('button');
    btnPendiente.type = 'button';
    btnPendiente.id = 'btn-pendiente';
    btnPendiente.onclick = () => alternarEnLista('pendientes', item.titulo);
    accionesListas.append(btnFavorito, btnPendiente);
    div.querySelector('.detalle-info').appendChild(accionesListas);
    actualizarBotonesListas(item.titulo);

    // Recomendaciones
    if (item.genero) {
        const parecidos = todosLosDatos.filter(i => i.genero === item.genero && i.titulo !== item.titulo).slice(0, 5);
        if (parecidos.length > 0) {
            contenidoResultados.innerHTML += `<hr style="border-color:#444; margin:30px 0;">`;
            crearSeccionCarrusel(`✨ También te puede interesar en ${item.genero}:`, parecidos, contenidoResultados, false, null);
        }
    }
}


function buscarPorActor(actor) {
    cambiarPantalla(`Filmografía de: ${actor}`, 'actor', actor);
    contenidoResultados.innerHTML = '';
    const consulta = limpiarTexto(actor);
    const resultados = todosLosDatos.filter(item => obtenerNombresActores(item).some(nombre =>
        limpiarTexto(nombre) === consulta || similitudNombreActor(actor, nombre) >= 0.72
    ));
    if (resultados.length) dibujarGrilla(resultados);
    else contenidoResultados.innerHTML = '<p>No encontramos títulos asociados a ese actor.</p>';
}

// 11.5. Favoritos y lista para ver más tarde
function guardarListasPersonales() {
    try {
        localStorage.setItem('kaizokuFavoritos', JSON.stringify(listasPersonales.favoritos));
        localStorage.setItem('kaizokuPendientes', JSON.stringify(listasPersonales.pendientes));
    } catch (error) {
        console.error('No se pudieron guardar las listas en este navegador.', error);
        alert('No se pudieron guardar tus listas. Comprueba el espacio disponible del navegador.');
    }
}

function alternarEnLista(tipo, titulo) {
    if (!listasPersonales[tipo]) return;
    const lista = listasPersonales[tipo];
    const indice = lista.indexOf(titulo);
    if (indice >= 0) lista.splice(indice, 1);
    else if (!lista.includes(titulo)) lista.push(titulo);
    guardarListasPersonales();
    actualizarBotonesListas(titulo);
}

function actualizarBotonesListas(titulo) {
    const favorito = document.getElementById('btn-favorito');
    const pendiente = document.getElementById('btn-pendiente');
    if (favorito) favorito.textContent = listasPersonales.favoritos.includes(titulo) ? '❤️ Quitar de favoritos' : '❤️ Añadir a favoritos';
    if (pendiente) pendiente.textContent = listasPersonales.pendientes.includes(titulo) ? '📌 Quitar de pendientes' : '📌 Añadir a pendientes';
}

function mostrarMiLista(tipo) {
    const esFavoritos = tipo === 'favoritos';
    const nombre = esFavoritos ? 'Mis favoritos' : 'Ver más tarde';
    cambiarPantalla(nombre, 'miLista', tipo);
    dropdownMenu.classList.add('oculto');
    contenidoResultados.innerHTML = '';

    const titulos = listasPersonales[tipo] || [];
    const items = titulos.map(titulo => todosLosDatos.find(item => item.titulo === titulo)).filter(Boolean);
    const acciones = document.createElement('div');
    acciones.className = 'acciones-descarga-lista';
    const descargarTxt = document.createElement('button');
    descargarTxt.textContent = '⬇ Descargar TXT';
    descargarTxt.onclick = () => descargarLista(tipo, 'txt');
    const descargarJson = document.createElement('button');
    descargarJson.textContent = '⬇ Descargar JSON';
    descargarJson.onclick = () => descargarLista(tipo, 'json');
    acciones.append(descargarTxt, descargarJson);
    contenidoResultados.appendChild(acciones);

    if (!items.length) {
        const mensaje = document.createElement('p');
        mensaje.textContent = esFavoritos ? 'Todavía no has añadido títulos a favoritos.' : 'Todavía no has añadido títulos a tu lista para ver más tarde.';
        contenidoResultados.appendChild(mensaje);
        return;
    }

    const grid = document.createElement('div');
    grid.className = 'contenedor-tarjetas';
    grid.style.flexWrap = 'wrap';
    items.forEach(item => {
        const envoltorio = document.createElement('div');
        envoltorio.className = 'elemento-lista-personal';
        envoltorio.appendChild(crearTarjeta(item));
        const quitar = document.createElement('button');
        quitar.className = 'btn-quitar-lista';
        quitar.textContent = 'Quitar';
        quitar.onclick = () => {
            listasPersonales[tipo] = listasPersonales[tipo].filter(t => t !== item.titulo);
            guardarListasPersonales();
            mostrarMiLista(tipo);
        };
        envoltorio.appendChild(quitar);
        grid.appendChild(envoltorio);
    });
    contenidoResultados.appendChild(grid);
}

function descargarLista(tipo, formato) {
    const titulos = listasPersonales[tipo] || [];
    const items = titulos.map(titulo => todosLosDatos.find(item => item.titulo === titulo)).filter(Boolean);
    const nombre = tipo === 'favoritos' ? 'mis_favoritos' : 'ver_mas_tarde';
    let contenido, mime, extension;
    if (formato === 'json') {
        contenido = JSON.stringify(items, null, 2);
        mime = 'application/json;charset=utf-8';
        extension = 'json';
    } else {
        contenido = items.map((item, i) => `${i + 1}. ${item.titulo}${item.anio ? ` (${item.anio})` : ''}`).join('\n');
        mime = 'text/plain;charset=utf-8';
        extension = 'txt';
    }
    const archivo = new Blob([contenido], {type: mime});
    const url = URL.createObjectURL(archivo);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `${nombre}.${extension}`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);
}

// 12. Navegación
function cambiarPantalla(titulo, funcion, args) {
    if (funcion) historialNavegacion.push({funcion, args});
    pantallaInicio.classList.add('oculto');
    pantallaResultados.classList.remove('oculto');
    tituloPantalla.textContent = titulo;
    btnAtras.style.display = historialNavegacion.length > 1 ? 'inline-block' : 'none';
    
    carruselesActivos.forEach(clearInterval);
    carruselesActivos = [];
}

function irAtras() {
    if (historialNavegacion.length > 1) {
        historialNavegacion.pop();
        const anterior = historialNavegacion.pop();
        if (anterior.funcion === 'detalle') verDetalle(anterior.args);
        else if (anterior.funcion === 'generos') mostrarGeneros(anterior.args);
        else if (anterior.funcion === 'listaGenero') verListaCompletaGenero(anterior.args.genero, anterior.args.tipo);
        else if (anterior.funcion === 'actor') buscarPorActor(anterior.args);
        else if (anterior.funcion === 'miLista') mostrarMiLista(anterior.args);
        else if (anterior.funcion === 'buscar') realizarBusquedaInteligente(anterior.args);
    }
}

function volverInicio() {
    historialNavegacion = [];
    pantallaResultados.classList.add('oculto');
    pantallaInicio.classList.remove('oculto');
    inputBusqueda.value = '';
    listaHistorial.classList.add('oculto');
    carruselesActivos.forEach(clearInterval);
    carruselesActivos = [];
    dibujarInicio();
}

// 13. Historial Visual
function actualizarHistorialVisual() {
    listaHistorial.innerHTML = '';
    historialBusqueda.forEach(texto => {
        const li = document.createElement('li');
        li.textContent = texto;
        li.onclick = () => { inputBusqueda.value = texto; ejecutarBusqueda(); };
        listaHistorial.appendChild(li);
    });
}

inputBusqueda.addEventListener('focus', () => listaHistorial.classList.remove('oculto'));
btnBuscar.addEventListener('click', ejecutarBusqueda);
inputBusqueda.addEventListener('keypress', (e) => { if (e.key === 'Enter') ejecutarBusqueda(); });

// Lightbox
function abrirFotoGrande(ruta) { imgLightbox.src = ruta; lightbox.classList.remove('oculto'); }
function cerrarLightbox() { lightbox.classList.add('oculto'); imgLightbox.src = ''; }

// 14. Lógica para Arrastrar con el Dedo (Móvil)
function habilitarArrastreTactil() {
    const carruseles = document.querySelectorAll('.contenedor-tarjetas, .elenco-scroll');
    carruseles.forEach(carrusel => {
        let isDown = false;
        let startX;
        let scrollLeft;

        carrusel.addEventListener('mousedown', (e) => {
            isDown = true;
            carrusel.style.cursor = 'grabbing';
            startX = e.pageX - carrusel.offsetLeft;
            scrollLeft = carrusel.scrollLeft;
        });
        carrusel.addEventListener('mouseleave', () => { isDown = false; carrusel.style.cursor = 'grab'; });
        carrusel.addEventListener('mouseup', () => { isDown = false; carrusel.style.cursor = 'grab'; });
        carrusel.addEventListener('mousemove', (e) => {
            if (!isDown) return;
            e.preventDefault();
            const x = e.pageX - carrusel.offsetLeft;
            const walk = (x - startX) * 2; 
            carrusel.scrollLeft = scrollLeft - walk;
        });

        carrusel.addEventListener('touchstart', (e) => {
            isDown = true;
            startX = e.touches[0].pageX - carrusel.offsetLeft;
            scrollLeft = carrusel.scrollLeft;
        }, { passive: true });

        carrusel.addEventListener('touchend', () => { isDown = false; });

        carrusel.addEventListener('touchmove', (e) => {
            if (!isDown) return;
            const x = e.touches[0].pageX - carrusel.offsetLeft;
            const walk = (x - startX) * 2;
            carrusel.scrollLeft = scrollLeft - walk;
        }, { passive: true });
    });
}