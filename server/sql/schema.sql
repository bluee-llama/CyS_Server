-- Esquema de base de datos para CyS_Server (Fase II)
-- Ejecutar sobre MySQL / MariaDB (XAMPP)

CREATE DATABASE IF NOT EXISTS cys_fase2
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE cys_fase2;

-- 1. Tabla de usuarios y sus credenciales criptográficas
CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash_login VARCHAR(255) NOT NULL,
  clave_publica TEXT NOT NULL,
  clave_privada_cifrada TEXT NOT NULL,
  fecha_registro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Tabla de archivos físicos almacenados en el servidor (sin duplicados)
CREATE TABLE IF NOT EXISTS archivos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre_archivo VARCHAR(255) NOT NULL,
  ruta_fisica_servidor VARCHAR(500) NOT NULL,
  fecha_subida DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 3. Tabla intermedia N:M de permisos y claves AES envueltas por usuario
CREATE TABLE IF NOT EXISTS permisos (
  id_archivo INT NOT NULL,
  id_usuario INT NOT NULL,
  clave_aes_envuelta TEXT NOT NULL,
  fecha_asignacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_archivo, id_usuario),
  CONSTRAINT fk_permisos_archivo
    FOREIGN KEY (id_archivo) REFERENCES archivos(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_permisos_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuarios(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;
